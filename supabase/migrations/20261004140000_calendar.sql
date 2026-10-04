-- Private calendar feed.
--
-- profiles.timezone: next check dates are calendar days in the owner's timezone. The feed runs on a
-- UTC server, so it needs to know which "today" to use. The app keeps it in step with the browser.
--
-- calendar_feed(token): service role only (the Netlify Function). Resolves a live calendar token to
-- its owner and returns just what the feed needs, in one call: the owner's timezone and, per active
-- plant, name, check interval and the latest check by anyone (so "previous home" checks move the
-- date, as in the app). No notes, rooms or ids beyond the plant id. NULL for an unknown or revoked
-- token, so the function can 404 without telling the two apart.

alter table public.profiles add column timezone text not null default 'UTC'
  check (char_length(timezone) between 1 and 64);
grant update (timezone) on public.profiles to authenticated;

create function public.calendar_feed(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  owner uuid;
begin
  select t.owner_id into owner from public.calendar_tokens t
    where t.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and t.revoked_at is null;
  if owner is null then
    return null;
  end if;
  return jsonb_build_object(
    'timezone', (select timezone from public.profiles where id = owner),
    'plants', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id,
               'name', p.name,
               'check_interval_days', p.check_interval_days,
               'last_checked_at', (select max(c.checked_at) from public.checks c where c.plant_id = p.id)
             ) order by p.name)
      from public.plants p
      where p.owner_id = owner and p.archived_at is null
    ), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.calendar_feed(text) from public, anon, authenticated;
grant execute on function public.calendar_feed(text) to service_role;
