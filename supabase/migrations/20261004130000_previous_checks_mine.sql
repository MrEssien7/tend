-- All "previous home" checks for every plant the caller currently owns, in one request (the list
-- needs them for next check dates). Same rules as previous_checks(plant): date, result and label
-- only, never notes, owner ids or check ids. plant_id is safe to return: the caller owns the plant.

create function public.previous_checks_mine()
returns table (plant_id uuid, checked_at timestamptz, result text, source text)
language sql
stable
security definer
set search_path = ''
as $$
  select c.plant_id, c.checked_at, c.result, 'previous home'::text
  from public.checks c
  join public.plants p on p.id = c.plant_id
  where p.owner_id = (select auth.uid())
    and c.owner_id <> p.owner_id
  order by c.checked_at desc;
$$;

revoke execute on function public.previous_checks_mine() from public, anon;
grant execute on function public.previous_checks_mine() to authenticated;
