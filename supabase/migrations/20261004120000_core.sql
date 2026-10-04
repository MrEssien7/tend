-- Tend core schema: profiles, plants, checks, calendar_tokens.
--
-- Security model: the browser uses the public anon key, so Row Level Security is the only thing
-- between one user's rows and another's. Every table has RLS on. Stage 1 policies give each user
-- their own rows only. Policies are permissive and scoped per action, so Stage 2 can add
-- circle-based read access as extra policies without changing these tables or these policies.
--
-- Defence in depth: table privileges are revoked from anon/authenticated and granted back per
-- column, so even a missing or mistaken policy can't expose or change columns that aren't granted.

create extension if not exists pgcrypto with schema extensions;

/* ---------- Tables ---------- */

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  -- 'organization' marks a dedicated account (e.g. for event plants), never a personal one.
  kind text not null default 'person' check (kind in ('person', 'organization')),
  created_at timestamptz not null default now()
);

create table public.plants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  species text check (char_length(species) <= 80),
  room text not null default '' check (char_length(room) <= 40),
  check_interval_days integer not null check (check_interval_days between 1 and 365),
  notes text not null default '' check (char_length(notes) <= 500),
  archived_at timestamptz,
  created_at timestamptz not null default now()
);
create index plants_owner_idx on public.plants (owner_id);

-- owner_id is whoever wrote the check. It stays with that user if the plant later changes hands.
create table public.checks (
  id uuid primary key default gen_random_uuid(),
  plant_id uuid not null references public.plants (id),
  owner_id uuid not null default auth.uid() references public.profiles (id),
  checked_at timestamptz not null default now(),
  result text not null check (result in ('watered', 'skipped')),
  note text check (char_length(note) <= 200)
);
create index checks_plant_idx on public.checks (plant_id, checked_at desc);
create index checks_owner_idx on public.checks (owner_id);

create table public.calendar_tokens (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id),
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index calendar_tokens_one_live on public.calendar_tokens (owner_id) where revoked_at is null;

/* ---------- Profile for every new auth user ---------- */

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

/* ---------- Privileges ---------- */

revoke all on public.profiles, public.plants, public.checks, public.calendar_tokens from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

grant select on public.plants to authenticated;
grant insert (name, species, room, check_interval_days, notes) on public.plants to authenticated;
grant update (name, species, room, check_interval_days, notes, archived_at) on public.plants to authenticated;
-- No delete: plants are archived so history survives. owner_id is never client-writable.

grant select on public.checks to authenticated;
-- checked_at is not client-writable: check times come from the server clock.
grant insert (plant_id, result, note) on public.checks to authenticated;
grant delete on public.checks to authenticated; -- Undo

grant select (id, created_at, revoked_at) on public.calendar_tokens to authenticated;
-- Tokens are created and revoked only through rotate_calendar_token().

/* ---------- Row Level Security ---------- */

alter table public.profiles enable row level security;
alter table public.plants enable row level security;
alter table public.checks enable row level security;
alter table public.calendar_tokens enable row level security;

-- (select auth.uid()) is evaluated once per statement instead of once per row.

create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "profiles: update own" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "plants: owner reads" on public.plants
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "plants: owner inserts" on public.plants
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "plants: owner updates" on public.plants
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Checks are readable only by the user who wrote them, even after the plant changes owner.
create policy "checks: writer reads" on public.checks
  for select to authenticated using (owner_id = (select auth.uid()));
-- You can only log a check on a plant you currently own and haven't archived.
create policy "checks: owner of live plant inserts" on public.checks
  for insert to authenticated with check (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.plants p
      where p.id = plant_id and p.owner_id = (select auth.uid()) and p.archived_at is null
    )
  );
-- Undo: delete your own check, only while you still own the plant (keeps a new owner's
-- "previous home" history stable).
create policy "checks: writer deletes while owning plant" on public.checks
  for delete to authenticated using (
    owner_id = (select auth.uid())
    and exists (select 1 from public.plants p where p.id = plant_id and p.owner_id = (select auth.uid()))
  );

create policy "calendar_tokens: owner reads" on public.calendar_tokens
  for select to authenticated using (owner_id = (select auth.uid()));

/* ---------- Calendar link ---------- */

-- Revokes any live token and returns a new one. Only the SHA-256 hash is stored; the plaintext is
-- returned once, for the private calendar URL.
create function public.rotate_calendar_token()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  token text;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  update public.calendar_tokens set revoked_at = now() where owner_id = uid and revoked_at is null;
  token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.calendar_tokens (owner_id, token_hash)
    values (uid, encode(extensions.digest(token, 'sha256'), 'hex'));
  return token;
end;
$$;

revoke execute on function public.rotate_calendar_token() from public, anon;
grant execute on function public.rotate_calendar_token() to authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
