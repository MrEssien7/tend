-- Daily reminder email.
--
-- email_sends: one row per owner per local date once that day's email is claimed, so overlapping or
-- retried runs can't send twice. Server-only: RLS on, no policies, no client privileges.
--
-- daily_digest_candidates(): service role only. For every profile with at least one active plant:
-- the account email, timezone and, per active plant, name, interval and latest check by anyone
-- (previous-home checks move the date, as in the app and the calendar). No notes or rooms.

create table public.email_sends (
  owner_id uuid not null references public.profiles (id) on delete cascade,
  local_date date not null,
  sent_at timestamptz not null default now(),
  primary key (owner_id, local_date)
);
revoke all on public.email_sends from anon, authenticated;
alter table public.email_sends enable row level security;

create function public.daily_digest_candidates()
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
           'plants', (
             select jsonb_agg(jsonb_build_object(
                      'id', p.id,
                      'name', p.name,
                      'check_interval_days', p.check_interval_days,
                      'last_checked_at', (select max(c.checked_at) from public.checks c where c.plant_id = p.id)
                    ) order by p.name)
             from public.plants p
             where p.owner_id = pr.id and p.archived_at is null
           )
         )), '[]'::jsonb)
  from public.profiles pr
  join auth.users u on u.id = pr.id
  where u.email is not null
    and exists (select 1 from public.plants p where p.owner_id = pr.id and p.archived_at is null);
$$;

revoke execute on function public.daily_digest_candidates() from public, anon, authenticated;
grant execute on function public.daily_digest_candidates() to service_role;
