-- 50 state spots, not 51 (Benjamin, Dec 4): drop Washington, DC from the States tick list.
-- Its spot is 1.9 mi from a McDonald's.
--
-- - The DC spot is retired: it leaves the list and can't be ticked. Anyone who already ticked it
--   keeps the tick and its points in their history; it just no longer counts toward the 50.
-- - The monthly data import skips DC from now on, so it doesn't come back.

update fff.extremes set active = false, retired_at = coalesce(retired_at, now()), updated_at = now()
where kind = 'state' and state = 'DC' and active;

create or replace function fff_private.skip_non_state_spots() returns trigger
language plpgsql set search_path = fff, extensions, public as $$
begin
  if new.kind = 'state' and new.state = 'DC' then return null; end if;
  return new;
end $$;
revoke all on function fff_private.skip_non_state_spots() from public, anon, authenticated;

drop trigger if exists skip_non_state_spots on fff_private.stage_spots;
create trigger skip_non_state_spots before insert on fff_private.stage_spots
  for each row execute function fff_private.skip_non_state_spots();
