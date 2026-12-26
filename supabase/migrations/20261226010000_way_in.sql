-- The way in, and the way out: care pages, cards a person can hand over, codes by email, staying
-- signed in, and leaving with everything deleted.
--
-- What other people may see about a plant is kept apart from what its owner wrote about it. A tag's
-- page and a card get public_name, grower and the kind of plant. name, room and notes stay with
-- the owner, and don't even reach the plant's next one.
--
-- Signed-in owner, on their own plants:
--   make_tag(plant)                       the permanent code printed on the pot's tag
--   give_plant(plant, name, grower)       a card that works now, once, for 90 days
--   keep_plant(plant)                     calls the card back
-- Server only (Netlify Functions with the secret key):
--   tag_face(code)                        what a tag's page may show to anyone who scans it
--   card_face(token, user)                what a card's page may show to whoever holds the card
--   claim_plant(token, user)              replaced: same rules, but a second press is harmless and
--                                         the plant arrives under its public name
--   code_slot(email, card), code_slot_free(email)   how often codes may be sent
--   emails_today()                        how much of the day's email is used up
--   account_for(email)                    is there an account to send a code to?
--   device_add(user, hash), device_back(hash)       browsers that stay signed in
--   erase_account(user)                   everything somebody has in Tend, except the sign-in itself
--   wait_for_opening(email)               somebody without a card wants to hear when they can join
--   sweep()                               hourly: forgets what has run out, and lists addresses that
--                                         asked for a code a week ago and never used it

/* ---------- What others may see ---------- */

alter table public.plants
  add column public_name text check (char_length(btrim(public_name)) between 1 and 60),
  add column grower text check (char_length(btrim(grower)) between 1 and 40),
  -- Eight characters nobody can misread (no i, l, o, 0 or 1). Not a secret: it's printed on the pot.
  add column tag_code text unique check (tag_code ~ '^[a-hjkmnp-z2-9]{8}$'),
  -- When it came to the person who has it now. created_at is when it was first added, by anyone.
  add column since timestamptz;
update public.plants set since = created_at where since is null;
alter table public.plants alter column since set default now(), alter column since set not null;

grant update (public_name, grower) on public.plants to authenticated;
-- tag_code and since are set by the functions below, never by a client.

-- Whose words are on a plant's tag. They stay on it when it changes hands, and go when that person
-- leaves. In a table of its own, so the next owner can't read who it was.
create table public.tag_words (
  plant_id uuid primary key references public.plants (id) on delete cascade,
  written_by uuid references public.profiles (id) on delete cascade
);
create index tag_words_written_by_idx on public.tag_words (written_by);
revoke all on public.tag_words from anon, authenticated;
alter table public.tag_words enable row level security;

create function public.keep_tag_writer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    insert into public.tag_words (plant_id, written_by) values (new.id, auth.uid())
      on conflict (plant_id) do update set written_by = excluded.written_by;
  end if;
  return null;
end;
$$;
create trigger plants_tag_writer after update of public_name, grower on public.plants
  for each row when (old.public_name is distinct from new.public_name or old.grower is distinct from new.grower)
  execute function public.keep_tag_writer();

-- Noon on the day something happened. Whoever has the plant next may know the day, not that somebody
-- was up at five in the morning.
create function public.day_only(p_at timestamptz, p_zone text)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  return (date_trunc('day', p_at at time zone coalesce(p_zone, 'UTC')) + interval '12 hours') at time zone coalesce(p_zone, 'UTC');
exception when invalid_parameter_value then
  return (date_trunc('day', p_at at time zone 'UTC') + interval '12 hours') at time zone 'UTC';
end;
$$;

create function public.make_tag(p_plant uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  letters constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  bytes bytea;
  code text;
begin
  select tag_code into code from public.plants where id = p_plant and owner_id = auth.uid() for update;
  if not found then
    raise exception 'plant not found' using errcode = '42501';
  end if;
  -- A printed tag has to keep working, so the code never changes once it exists.
  while code is null loop
    bytes := extensions.gen_random_bytes(8);
    select string_agg(substr(letters, get_byte(bytes, i) % 31 + 1, 1), '' order by i) into code from generate_series(0, 7) as i;
    begin
      update public.plants set tag_code = code where id = p_plant;
    exception when unique_violation then
      code := null;
    end;
  end loop;
  return code;
end;
$$;

create function public.tag_face(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('name', p.public_name, 'grower', p.grower, 'species', p.species)
  from public.plants p where p.tag_code = p_code;
$$;

/* ---------- Giving a plant away ---------- */

-- One step for handing a plant over in person: says what the next owner will read, and returns a
-- card that works at once. Any earlier card for the plant stops working. The plant stays with its
-- owner until somebody uses the card.
create function public.give_plant(p_plant uuid, p_name text, p_grower text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  token text := encode(extensions.gen_random_bytes(16), 'hex');
  ends timestamptz := now() + interval '90 days';
begin
  update public.plants set public_name = btrim(p_name), grower = nullif(btrim(p_grower), ''), sold_at = now()
    where id = p_plant and owner_id = uid and archived_at is null;
  if not found then
    raise exception 'plant not found' using errcode = '42501';
  end if;
  update public.claim_tokens set revoked_at = now()
    where plant_id = p_plant and used_at is null and revoked_at is null;
  insert into public.claim_tokens (plant_id, created_by, token_hash, valid_days, activated, expires_at)
    values (p_plant, uid, encode(extensions.digest(token, 'sha256'), 'hex'), 90, true, ends);
  return jsonb_build_object('token', token, 'expires_at', ends);
end;
$$;

create function public.keep_plant(p_plant uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.plants set sold_at = null where id = p_plant and owner_id = auth.uid();
  if not found then
    raise exception 'plant not found' using errcode = '42501';
  end if;
  update public.claim_tokens set revoked_at = now()
    where plant_id = p_plant and used_at is null and revoked_at is null;
end;
$$;

-- What the page behind a card may say. Only a card that could be used right now shows the plant.
--   ready   it can be used now         yours   this person already used it (plant: its id)
--   own     the person who gave it     off     not switched on yet
--   used    by somebody else           ended   its 90 days are up
--   back    called back, or replaced by a newer card            unknown   no such card
create function public.card_face(p_token text, p_user uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t public.claim_tokens%rowtype;
  p public.plants%rowtype;
  c record;
begin
  select * into t from public.claim_tokens where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if not found then return jsonb_build_object('state', 'unknown'); end if;
  select * into p from public.plants where id = t.plant_id;
  if t.used_at is not null then
    if t.used_by = p_user and p.owner_id = p_user then
      return jsonb_build_object('state', 'yours', 'plant', p.id);
    end if;
    return jsonb_build_object('state', 'used');
  end if;
  if t.revoked_at is not null or p.owner_id <> t.created_by or p.archived_at is not null then
    return jsonb_build_object('state', 'back');
  end if;
  if p.owner_id = p_user then return jsonb_build_object('state', 'own', 'plant', p.id); end if;
  if not t.activated then return jsonb_build_object('state', 'off'); end if;
  if p.sold_at is null then return jsonb_build_object('state', 'back'); end if;
  if t.expires_at <= now() then return jsonb_build_object('state', 'ended', 'expires_at', t.expires_at); end if;
  select k.checked_at, k.result into c from public.checks k where k.plant_id = p.id order by k.checked_at desc limit 1;
  return jsonb_build_object(
    'state', 'ready', 'name', p.public_name, 'grower', p.grower, 'species', p.species,
    'every', p.check_interval_days, 'expires_at', t.expires_at,
    'last_checked_at', public.day_only(c.checked_at, (select timezone from public.profiles where id = p.owner_id)), 'last_result', c.result,
    'checks', (select count(*) from public.checks k where k.plant_id = p.id));
end;
$$;

-- Same hand-over as before, with three changes:
-- * pressing twice, or a reply that got lost on the way, gives the same person the same plant again;
-- * it arrives under its public name, because what the last owner called it is theirs;
-- * it locks the plant before the card, like every other function here, so two can't wait on each other.
create or replace function public.claim_plant(p_token text, p_new_owner uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  hash text := encode(extensions.digest(p_token, 'sha256'), 'hex');
  t public.claim_tokens%rowtype;
  p public.plants%rowtype;
begin
  select * into p from public.plants where id = (select plant_id from public.claim_tokens where token_hash = hash) for update;
  select * into t from public.claim_tokens where token_hash = hash for update;
  if not found then raise exception 'claim: unknown token' using errcode = 'P0001'; end if;
  if t.used_at is not null then
    if t.used_by = p_new_owner and p.owner_id = p_new_owner then return p.id; end if;
    raise exception 'claim: token already used' using errcode = 'P0001';
  end if;
  if t.revoked_at is not null then raise exception 'claim: token revoked' using errcode = 'P0001'; end if;
  if not t.activated then raise exception 'claim: token not active' using errcode = 'P0001'; end if;
  if t.expires_at <= now() then raise exception 'claim: token expired' using errcode = 'P0001'; end if;
  if p.owner_id <> t.created_by or p.sold_at is null or p.archived_at is not null then
    raise exception 'claim: plant no longer available' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_new_owner) then
    raise exception 'claim: unknown new owner' using errcode = 'P0001';
  end if;
  if p_new_owner = p.owner_id then
    raise exception 'claim: already the owner' using errcode = 'P0001';
  end if;

  update public.plants
    set owner_id = p_new_owner, name = coalesce(public_name, species, 'My plant'), notes = '', room = '', sold_at = null, since = now()
    where id = p.id;
  update public.claim_tokens set used_at = now(), used_by = p_new_owner where id = t.id;
  insert into public.transfers (plant_id, from_owner, to_owner, claim_token_id)
    values (p.id, p.owner_id, p_new_owner, t.id);
  return p.id;
end;
$$;

/* ---------- Codes by email ---------- */

-- One row per code asked for, kept for a day. Only a hash of the address, so a list of who tried to
-- sign in never exists.
create table public.code_sends (
  id bigint generated always as identity primary key,
  email_hash text not null,
  card_id uuid references public.claim_tokens (id) on delete cascade,
  mailed boolean not null, -- false for an address without an account, which gets no email
  sent_at timestamptz not null default now()
);
create index code_sends_email_idx on public.code_sends (email_hash, sent_at);
create index code_sends_card_idx on public.code_sends (card_id);
revoke all on public.code_sends from anon, authenticated;
alter table public.code_sends enable row level security;

-- Emails Tend sent in the last 24 hours, codes and reminders. The free plan stops at 100 a day.
create function public.emails_today()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from public.code_sends where mailed and sent_at > now() - interval '1 day')::int
       + (select count(*) from public.email_sends where sent_at > now() - interval '1 day')::int;
$$;

-- Takes a place in the queue, or says why not:
--   soon     the last one went out under 40 seconds ago
--   enough   5 an hour or 10 a day for one address, 10 a day for one card, or 30 a day for all the cards
--            of one person. An organization giving plants away at an event has no limit of its own.
--   full     the day's email is used up. Everybody hears this, with an account or without.
create function public.code_slot(p_email text, p_token text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  who text := encode(extensions.digest(lower(btrim(p_email)), 'sha256'), 'hex');
  card uuid;
  giver uuid;
begin
  delete from public.code_sends where sent_at < now() - interval '1 day';
  if p_token is not null then
    select id, created_by into card, giver from public.claim_tokens where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  end if;
  -- Two requests at the same moment take turns.
  perform pg_advisory_xact_lock(hashtextextended(who, 0));
  if exists (select 1 from public.code_sends where email_hash = who and sent_at > now() - interval '40 seconds') then
    return 'soon';
  end if;
  if (select count(*) from public.code_sends where email_hash = who and sent_at > now() - interval '1 hour') >= 5
    or (select count(*) from public.code_sends where email_hash = who) >= 10
    or (select count(*) from public.code_sends where card_id = card) >= 10
    or ((select count(*) from public.code_sends s join public.claim_tokens t on t.id = s.card_id where t.created_by = giver) >= 30
        and not exists (select 1 from public.profiles where id = giver and kind = 'organization')) then
    return 'enough';
  end if;
  if public.emails_today() >= 95 then return 'full'; end if;
  insert into public.code_sends (email_hash, card_id, mailed)
    values (who, card, card is not null or public.account_for(p_email) is not null);
  return 'ok';
end;
$$;

-- The email couldn't be sent, so asking again shouldn't have to wait.
create function public.code_slot_free(p_email text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.code_sends where id = (
    select id from public.code_sends
    where email_hash = encode(extensions.digest(lower(btrim(p_email)), 'sha256'), 'hex')
    order by sent_at desc, id desc limit 1);
$$;

create function public.account_for(p_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from auth.users where email = lower(btrim(p_email)); -- stored in lower case
$$;

/* ---------- Staying signed in ---------- */

-- Safari forgets what a site saved after a week without a visit, and many plants wait longer than
-- that. So each browser also holds a cookie the server set, and this table holds its hash.
create table public.devices (
  token_hash text primary key,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at timestamptz not null default now()
);
create index devices_owner_idx on public.devices (owner_id);
revoke all on public.devices from anon, authenticated;
alter table public.devices enable row level security;

-- Remembers a browser. Ten for each person: the one used longest ago makes room.
create function public.device_add(p_user uuid, p_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.devices (token_hash, owner_id) values (p_hash, p_user);
  delete from public.devices where owner_id = p_user and token_hash not in (
    select token_hash from public.devices where owner_id = p_user order by used_at desc, created_at desc limit 10);
end;
$$;

-- The address to sign back in for a browser we remember, or null. A year without a visit is long enough.
create function public.device_back(p_hash text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  who uuid;
begin
  delete from public.devices where used_at < now() - interval '1 year';
  update public.devices set used_at = now() where token_hash = p_hash returning owner_id into who;
  return (select email from auth.users where id = who);
end;
$$;

/* ---------- Reminders can be turned off ---------- */

alter table public.profiles
  add column reminders boolean not null default true,
  -- In every reminder's "stop these" link, so it works without signing in.
  add column quiet_key uuid not null default gen_random_uuid() unique;
grant update (reminders) on public.profiles to authenticated;

create or replace function public.daily_digest_candidates()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'owner_id', pr.id,
           'email', u.email,
           'timezone', pr.timezone,
           'quiet_key', pr.quiet_key,
           'last_sent', (select max(s.local_date) from public.email_sends s where s.owner_id = pr.id),
           'plants', (
             select jsonb_agg(jsonb_build_object(
                      'id', p.id,
                      'name', p.name,
                      'since', p.since,
                      'check_interval_days', p.check_interval_days,
                      'last_checked_at', (select max(c.checked_at) from public.checks c where c.plant_id = p.id)
                    ) order by p.name)
             from public.plants p
             where p.owner_id = pr.id and p.archived_at is null
           )
         )), '[]'::jsonb)
  from public.profiles pr
  join auth.users u on u.id = pr.id
  where u.email is not null and pr.reminders
    and exists (select 1 from public.plants p where p.owner_id = pr.id and p.archived_at is null);
$$;

/* ---------- Leaving ---------- */

-- A plant somebody gave away keeps the days it was checked. If they leave, those rows lose the
-- person: no owner, no note. If the new owner leaves, the plant goes, and the last owner's own
-- checks stay theirs.
alter table public.checks alter column owner_id drop not null, alter column plant_id drop not null;
alter table public.checks drop constraint checks_plant_id_fkey,
  add constraint checks_plant_id_fkey foreign key (plant_id) references public.plants (id) on delete set null;
alter table public.claim_tokens drop constraint claim_tokens_plant_id_fkey,
  add constraint claim_tokens_plant_id_fkey foreign key (plant_id) references public.plants (id) on delete cascade;
-- A used card stays used when the person who used it leaves.
alter table public.claim_tokens drop constraint claim_tokens_check, add constraint claim_tokens_used_check check (used_by is null or used_at is not null);
-- A transfer is kept as a count: that a plant changed hands, and when. Not who.
alter table public.transfers
  alter column plant_id drop not null, alter column from_owner drop not null,
  alter column to_owner drop not null, alter column claim_token_id drop not null;
alter table public.transfers drop constraint transfers_plant_id_fkey, drop constraint transfers_claim_token_id_fkey,
  add constraint transfers_plant_id_fkey foreign key (plant_id) references public.plants (id) on delete set null,
  add constraint transfers_claim_token_id_fkey foreign key (claim_token_id) references public.claim_tokens (id) on delete set null;

-- <> skips rows with no owner, and those are exactly the ones a person who left gave away.
create or replace function public.previous_checks(p_plant uuid)
returns table (checked_at timestamptz, result text, source text)
language sql
stable
security definer
set search_path = ''
as $$
  select public.day_only(c.checked_at, (select timezone from public.profiles where id = p.owner_id)), c.result, 'previous home'::text
  from public.checks c
  join public.plants p on p.id = c.plant_id
  where c.plant_id = p_plant
    and p.owner_id = (select auth.uid())
    and c.owner_id is distinct from p.owner_id
  order by c.checked_at desc;
$$;

create or replace function public.previous_checks_mine()
returns table (plant_id uuid, checked_at timestamptz, result text, source text)
language sql
stable
security definer
set search_path = ''
as $$
  select c.plant_id, public.day_only(c.checked_at, (select timezone from public.profiles where id = p.owner_id)), c.result, 'previous home'::text
  from public.checks c
  join public.plants p on p.id = c.plant_id
  where p.owner_id = (select auth.uid())
    and c.owner_id is distinct from p.owner_id
  order by c.checked_at desc;
$$;

-- People without a card who asked to be told, once, when they can join. The address itself, because it
-- has to be written to. Nobody signed in or out can read it.
create table public.waiting (
  email text primary key check (email = lower(btrim(email)) and char_length(email) between 6 and 254),
  asked_at timestamptz not null default now()
);
revoke all on public.waiting from anon, authenticated;
alter table public.waiting enable row level security;

-- False when it's taken in all it can: 300 a day and 5,000 altogether, so nobody can fill the database.
create function public.wait_for_opening(p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(p_email));
begin
  perform pg_advisory_xact_lock(hashtext('waiting'));
  if exists (select 1 from public.waiting where email = v_email) then return true; end if;
  if (select count(*) >= 5000 or count(*) filter (where asked_at > now() - interval '1 day') >= 300 from public.waiting) then return false; end if;
  insert into public.waiting (email) values (v_email);
  return true;
end;
$$;

-- Everything but the sign-in, which the function deletes right after; the profile, devices and
-- email_sends go with that. Plants have no cascade from the profile, so if this step were ever
-- skipped, deleting the sign-in would fail instead of leaving plants behind that nobody owns.
create function public.erase_account(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Plants before cards, like every function here, so a card used at this very moment waits its turn.
  perform 1 from public.plants where owner_id = p_user for update;
  delete from public.checks where (owner_id = p_user or owner_id is null)
    and plant_id in (select id from public.plants where owner_id = p_user);
  delete from public.checks where owner_id = p_user and plant_id is null;
  update public.checks set owner_id = null, note = null where owner_id = p_user;
  update public.claim_tokens set used_by = null where used_by = p_user;
  delete from public.claim_tokens where created_by = p_user;
  -- A plant given away keeps the name on its tag, which is what it's called now. The grower's name goes.
  update public.plants set grower = null where id in (select plant_id from public.tag_words where written_by = p_user);
  update public.transfers set from_owner = null where from_owner = p_user;
  update public.transfers set to_owner = null where to_owner = p_user;
  delete from public.plants where owner_id = p_user;
  delete from public.calendar_tokens where owner_id = p_user;
  delete from public.waiting where email = (select lower(u.email) from auth.users u where u.id = p_user);
  delete from public.code_sends where email_hash = (select encode(extensions.digest(email, 'sha256'), 'hex') from auth.users where id = p_user);
end;
$$;

create function public.sweep()
returns table (id uuid)
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.code_sends s where s.sent_at < now() - interval '1 day';
  delete from public.devices d where d.used_at < now() - interval '1 year';
  delete from public.email_sends e where e.local_date < current_date - 60;
  -- They joined, or it has been eight months.
  delete from public.waiting w where w.asked_at < now() - interval '240 days'
    or exists (select 1 from auth.users u where lower(u.email) = w.email and u.last_sign_in_at is not null);
  return query
    select u.id from auth.users u
    where u.email_confirmed_at is null and u.last_sign_in_at is null
      and u.created_at < now() - interval '7 days'
      and not exists (select 1 from public.plants p where p.owner_id = u.id)
    limit 50;
end;
$$;

/* ---------- Function privileges ---------- */

revoke execute on function public.make_tag(uuid) from public, anon;
revoke execute on function public.give_plant(uuid, text, text) from public, anon;
revoke execute on function public.keep_plant(uuid) from public, anon;
grant execute on function public.make_tag(uuid) to authenticated;
grant execute on function public.give_plant(uuid, text, text) to authenticated;
grant execute on function public.keep_plant(uuid) to authenticated;

revoke execute on function public.keep_tag_writer() from public, anon, authenticated;
revoke execute on function public.day_only(timestamptz, text) from public, anon, authenticated;
revoke execute on function public.emails_today() from public, anon, authenticated;
revoke execute on function public.tag_face(text) from public, anon, authenticated;
revoke execute on function public.card_face(text, uuid) from public, anon, authenticated;
revoke execute on function public.code_slot(text, text) from public, anon, authenticated;
revoke execute on function public.code_slot_free(text) from public, anon, authenticated;
revoke execute on function public.account_for(text) from public, anon, authenticated;
revoke execute on function public.device_add(uuid, text) from public, anon, authenticated;
revoke execute on function public.device_back(text) from public, anon, authenticated;
revoke execute on function public.erase_account(uuid) from public, anon, authenticated;
revoke execute on function public.wait_for_opening(text) from public, anon, authenticated;
revoke execute on function public.sweep() from public, anon, authenticated;
grant execute on function public.wait_for_opening(text) to service_role;
grant execute on function public.emails_today() to service_role;
grant execute on function public.tag_face(text) to service_role;
grant execute on function public.card_face(text, uuid) to service_role;
grant execute on function public.code_slot(text, text) to service_role;
grant execute on function public.code_slot_free(text) to service_role;
grant execute on function public.account_for(text) to service_role;
grant execute on function public.device_add(uuid, text) to service_role;
grant execute on function public.device_back(text) to service_role;
grant execute on function public.erase_account(uuid) to service_role;
grant execute on function public.sweep() to service_role;
