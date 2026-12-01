-- Testers can move their home pin any time (bug report #26): the season lock (Decision #6)
-- blocks re-running onboarding's home step. Everyone else keeps the lock.
create or replace function fff.set_home(p_lat double precision, p_lon double precision)
returns jsonb language plpgsql security definer set search_path = fff, extensions, public as $$
declare uid uuid := auth.uid(); me fff.profiles; cur fff.seasons := fff_private.season_for(now());
begin
  if uid is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select * into me from fff.profiles where id = uid for update;
  if me.home_point is not null and me.home_season_id = cur.id and not coalesce(me.is_tester, false) then
    raise exception 'home_locked' using errcode = 'P0001', detail = cur.ends_at::text;
  end if;
  update fff.profiles set home_point = fff_private.point(p_lat, p_lon), home_season_id = cur.id where id = uid;
  return jsonb_build_object('locked_until', cur.ends_at, 'season', cur.name);
end $$;
