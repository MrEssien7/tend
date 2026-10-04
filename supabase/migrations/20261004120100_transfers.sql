-- Plant transfers (schema and RLS now; the claim UI and Netlify function come after Milestone 2).
--
-- A plant moves to a new owner with a one-time claim token printed on a claim card handed over at
-- sale. The pot sticker is the permanent plant link and never transfers anything.
--
--   create_claim_token(plant)  owner makes a card; the token starts inactive
--   mark_sold(plant)           owner marks the plant sold; the card activates and its expiry
--                              clock starts now
--   claim_token_claimable(t)   service role only: lets the claim function check a card before
--                              inviting a new person to sign in (the token is not used up)
--   claim_plant(token, user)   service role only: one-time, atomic hand-over. The claimer signs in
--                              first; the Netlify Function passes the user id from their verified
--                              session, never from the request body
--   previous_checks(plant)     new owner sees earlier checks as date + result only
--
-- Only SHA-256 hashes of tokens are stored.

alter table public.plants add column sold_at timestamptz;

create table public.claim_tokens (
  id uuid primary key default gen_random_uuid(),
  plant_id uuid not null references public.plants (id),
  created_by uuid not null references public.profiles (id),
  token_hash text not null unique,
  activated boolean not null default false,
  valid_days integer not null check (valid_days between 1 and 365),
  -- Set when the card activates (at sale), so a card printed early doesn't run down on the shelf.
  expires_at timestamptz,
  used_at timestamptz,
  used_by uuid references public.profiles (id),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check ((used_at is null) = (used_by is null)),
  check (activated = (expires_at is not null))
);
-- At most one live (unused, unrevoked) card per plant.
create unique index claim_tokens_one_live on public.claim_tokens (plant_id) where used_at is null and revoked_at is null;

create table public.transfers (
  id uuid primary key default gen_random_uuid(),
  plant_id uuid not null references public.plants (id),
  from_owner uuid not null references public.profiles (id),
  to_owner uuid not null references public.profiles (id),
  transferred_at timestamptz not null default now(),
  claim_token_id uuid not null references public.claim_tokens (id)
);
create index transfers_plant_idx on public.transfers (plant_id);

revoke all on public.claim_tokens, public.transfers from anon, authenticated;

-- The issuing owner can see the state of their cards (never the hash).
grant select (id, plant_id, activated, valid_days, expires_at, used_at, revoked_at, created_at) on public.claim_tokens to authenticated;
-- transfers: no client access at all. Each row names both owners, so exposing it to either side
-- would leak the other's user id. Only the service role reads it.

alter table public.claim_tokens enable row level security;
alter table public.transfers enable row level security;

create policy "claim_tokens: issuer reads" on public.claim_tokens
  for select to authenticated using (created_by = (select auth.uid()));

/* ---------- Owner actions ---------- */

-- Make a claim card for a plant you own. Revokes any earlier live card for that plant. The token
-- is inactive until mark_sold(), and expires p_valid_days after the sale. Returns the plaintext
-- once, for printing.
create function public.create_claim_token(p_plant uuid, p_valid_days integer default 90)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  token text;
  sold boolean;
begin
  if p_valid_days is null or p_valid_days not between 1 and 365 then
    raise exception 'validity must be 1 to 365 days' using errcode = '22023';
  end if;
  select sold_at is not null into sold from public.plants
    where id = p_plant and owner_id = uid and archived_at is null
    for update;
  if not found then
    raise exception 'plant not found' using errcode = '42501';
  end if;
  update public.claim_tokens set revoked_at = now()
    where plant_id = p_plant and used_at is null and revoked_at is null;
  token := encode(extensions.gen_random_bytes(16), 'hex');
  -- A card made after the sale is active at once.
  insert into public.claim_tokens (plant_id, created_by, token_hash, valid_days, activated, expires_at)
    values (p_plant, uid, encode(extensions.digest(token, 'sha256'), 'hex'), p_valid_days,
            sold, case when sold then now() + make_interval(days => p_valid_days) end);
  return token;
end;
$$;

-- Mark a plant you own as sold. Activates its live claim card and starts its expiry clock.
create function public.mark_sold(p_plant uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  update public.plants set sold_at = coalesce(sold_at, now())
    where id = p_plant and owner_id = uid and archived_at is null;
  if not found then
    raise exception 'plant not found' using errcode = '42501';
  end if;
  update public.claim_tokens set activated = true, expires_at = now() + make_interval(days => valid_days)
    where plant_id = p_plant and created_by = uid and used_at is null and revoked_at is null and not activated;
end;
$$;

/* ---------- Claim (service role only) ---------- */

-- Called by the claim Netlify Function with the id of the signed-in claimer (from their verified
-- session). One transaction: validate the token, hand the plant over, clear its notes and room
-- (both describe the previous home), burn the token and record the transfer. Row locks make two simultaneous claims of one token impossible.
create function public.claim_plant(p_token text, p_new_owner uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.claim_tokens%rowtype;
  p public.plants%rowtype;
begin
  select * into t from public.claim_tokens
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    for update;
  if not found then raise exception 'claim: unknown token' using errcode = 'P0001'; end if;
  if t.used_at is not null then raise exception 'claim: token already used' using errcode = 'P0001'; end if;
  if t.revoked_at is not null then raise exception 'claim: token revoked' using errcode = 'P0001'; end if;
  if not t.activated then raise exception 'claim: token not active' using errcode = 'P0001'; end if;
  if t.expires_at <= now() then raise exception 'claim: token expired' using errcode = 'P0001'; end if;

  select * into p from public.plants where id = t.plant_id for update;
  if p.owner_id <> t.created_by or p.sold_at is null or p.archived_at is not null then
    raise exception 'claim: plant no longer available' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_new_owner) then
    raise exception 'claim: unknown new owner' using errcode = 'P0001';
  end if;
  if p_new_owner = p.owner_id then
    raise exception 'claim: already the owner' using errcode = 'P0001';
  end if;

  update public.plants set owner_id = p_new_owner, notes = '', room = '', sold_at = null where id = p.id;
  update public.claim_tokens set used_at = now(), used_by = p_new_owner where id = t.id;
  insert into public.transfers (plant_id, from_owner, to_owner, claim_token_id)
    values (p.id, p.owner_id, p_new_owner, t.id);
  return p.id;
end;
$$;

-- Read-only check used before inviting someone to sign in to claim: true only if the token could be
-- claimed right now. Doesn't use it up. Keeps the invite path from becoming an open sign-up.
create function public.claim_token_claimable(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.claim_tokens t join public.plants p on p.id = t.plant_id
    where t.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
      and t.activated and t.used_at is null and t.revoked_at is null and t.expires_at > now()
      and p.owner_id = t.created_by and p.sold_at is not null and p.archived_at is null
  );
$$;

/* ---------- Previous-home history ---------- */

-- For the plant's current owner: earlier checks written by anyone else, as date and result only.
-- No notes, no owner ids, no check ids. Anyone who doesn't own the plant gets no rows. The app
-- counts these toward the next check date but not toward the interval suggestion.
create function public.previous_checks(p_plant uuid)
returns table (checked_at timestamptz, result text, source text)
language sql
stable
security definer
set search_path = ''
as $$
  select c.checked_at, c.result, 'previous home'::text
  from public.checks c
  join public.plants p on p.id = c.plant_id
  where c.plant_id = p_plant
    and p.owner_id = (select auth.uid())
    and c.owner_id <> p.owner_id
  order by c.checked_at desc;
$$;

/* ---------- Function privileges ---------- */

revoke execute on function public.create_claim_token(uuid, integer) from public, anon;
revoke execute on function public.mark_sold(uuid) from public, anon;
revoke execute on function public.previous_checks(uuid) from public, anon;
revoke execute on function public.claim_plant(text, uuid) from public, anon, authenticated;
revoke execute on function public.claim_token_claimable(text) from public, anon, authenticated;
grant execute on function public.create_claim_token(uuid, integer) to authenticated;
grant execute on function public.mark_sold(uuid) to authenticated;
grant execute on function public.previous_checks(uuid) to authenticated;
grant execute on function public.claim_plant(text, uuid) to service_role;
grant execute on function public.claim_token_claimable(text) to service_role;
