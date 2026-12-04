-- Offline check-ins (Benjamin, Dec 2): no cell service at 1:20 PM, or at a tick spot,
-- shouldn't cost you the check-in. The phone saves it with the time it was made and sends
-- it when service comes back; the server scores it for that time.
--
-- The server already took late uploads (p_logged_at, game_settings.late_upload_grace).
-- This adds:
-- - late_upload_grace 24 hours -> 7 days, for multi-day trips to remote spots.
-- - logs.client_id: the phone's id for a check-in, so a retry after a lost answer returns
--   the first result instead of logging twice (or spending two Extra Fries).
-- - logs.uploaded_at: when it reached the server; logged_at stays when it was made.
--   uploaded_at - logged_at shows which check-ins came in late, for spotting misuse.
-- - p_time_zone: the phone's time zone at check-in, so an offline check-in in a new time
--   zone still matches that day's 1:20 PM ping there.
-- - Friends' pushes for late uploads say "was" / "ticked", not "is" / "just ticked".

alter table fff.game_settings alter column late_upload_grace set default '7 days';
update fff.game_settings set late_upload_grace = '7 days' where late_upload_grace = '24 hours';

alter table fff.logs add column if not exists client_id uuid;
alter table fff.logs add column if not exists uploaded_at timestamptz;
update fff.logs set uploaded_at = logged_at where uploaded_at is null;
alter table fff.logs alter column uploaded_at set default now(), alter column uploaded_at set not null;
create unique index if not exists logs_client_id on fff.logs (user_id, client_id) where client_id is not null;

-- New arguments, so the old five-argument version goes (the app calls it by name, and the
-- new arguments are optional, so builds already out keep working).
drop function if exists fff.submit_log(double precision, double precision, text, timestamptz, bigint);

-- Same as 20261201000002_push_copy.sql, plus the above.
create or replace function fff.submit_log(
  p_lat double precision,
  p_lon double precision,
  p_kind text default 'ping',
  p_logged_at timestamptz default null,
  p_extreme_id bigint default null,
  p_client_id uuid default null,
  p_time_zone text default null
) returns jsonb
language plpgsql security definer set search_path = fff, extensions, public as $$
declare
  uid uuid := auth.uid();
  s fff.game_settings := fff_private.settings();
  g geography := fff_private.point(p_lat, p_lon);
  t timestamptz := coalesce(p_logged_at, now());
  me fff.profiles;
  d fff.ping_deliveries;
  fr fff.extra_fries;
  ex fff.extremes;
  c record;
  dist numeric;
  season fff.seasons;
  v_log bigint;
  streak int;
  earned int := 0;
  credits int;
  who text;
  dv int;
  first_home boolean := false;
  late boolean;
  ld date;
  w_open timestamptz;
  prev fff.logs;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if p_kind not in ('ping', 'extra_fries', 'extreme') then raise exception 'bad_kind' using errcode = '22023'; end if;
  if t > now() + interval '2 minutes' then t := now(); end if;
  -- The same check-in sent twice (the answer was lost, so the phone tried again): return
  -- the first one instead of logging, or spending Extra Fries, twice.
  if p_client_id is not null then
    select * into prev from fff.logs where user_id = uid and client_id = p_client_id;
    if prev.id is not null then
      return jsonb_build_object(
        'log_id', prev.id, 'kind', prev.kind, 'zone', prev.zone, 'distance_mi', prev.distance_mi,
        'points', prev.points, 'region_code', prev.region_code, 'region_name', prev.region_name,
        'season', (select name from fff.seasons where id = prev.season_id),
        'streak', (select streak_count from fff.profiles where id = uid),
        'extra_fries_earned', (select count(*) from fff.extra_fries where earned_from_log_id = prev.id),
        'logged_at', prev.logged_at, 'repeat', true);
    end if;
  end if;
  if t < now() - s.late_upload_grace then raise exception 'too_late' using errcode = 'P0001'; end if;
  late := t < now() - interval '10 minutes';
  if p_time_zone is not null and not exists (select 1 from pg_timezone_names where name = p_time_zone) then
    p_time_zone := null;
  end if;

  select * into me from fff.profiles where id = uid for update;

  if p_kind = 'ping' then
    select * into d from fff.ping_deliveries
      where user_id = uid and log_id is null and status in ('open', 'missed')
        and t between opens_at and closes_at
      order by opens_at desc limit 1 for update;
    -- Offline in another time zone (the server still had the old one): 1:20 PM is wherever
    -- the phone was. Match that day's ping if the check-in fell in its window there.
    if d.id is null and p_time_zone is not null then
      ld := (t at time zone p_time_zone)::date;
      w_open := (ld + s.ping_local_time) at time zone p_time_zone;
      if t between w_open and w_open + s.ping_window then
        select * into d from fff.ping_deliveries
          where user_id = uid and log_id is null and status in ('open', 'missed') and not is_test
            and local_date = ld
          limit 1 for update;
      end if;
    end if;
    if d.id is null then raise exception 'no_open_ping' using errcode = 'P0001'; end if;
  elsif p_kind = 'extra_fries' then
    select * into fr from fff.extra_fries
      where user_id = uid and used_at is null and expires_at > t and earned_at <= t
      order by expires_at limit 1 for update;
    if fr.id is null then raise exception 'no_extra_fries' using errcode = 'P0001'; end if;
  else
    select * into ex from fff.extremes where id = p_extreme_id and active;
    if ex.id is null then raise exception 'no_such_spot' using errcode = 'P0001'; end if;
    if st_distance(ex.geom, g) > s.claim_radius_m then
      raise exception 'too_far' using errcode = 'P0001',
        detail = round((st_distance(ex.geom, g) * 3.28084)::numeric)::text || ' ft';
    end if;
    if exists (select 1 from fff.extreme_ticks k where k.user_id = uid
               and ((ex.kind = 'state' and k.kind = 'state' and k.state = ex.state) or k.extreme_id = ex.id)) then
      raise exception 'already_claimed' using errcode = 'P0001';
    end if;
  end if;

  dist := fff_private.nearest_store_mi(g);
  if dist is null then raise exception 'no_store_data' using errcode = 'P0001'; end if;
  select * into c from fff_private.classify(g, me.home_point);
  -- The first check-in after onboarding scores even at home (Decision #48).
  -- Decided by its own window now: once it's open, first_check_in_due is false.
  if p_kind = 'ping' and c.zone = 'home' and d.first_check_in is not null then
    c.zone := 'scoring';
    first_home := true;
  end if;
  season := fff_private.season_for(t);
  select max(id) into dv from fff.data_versions;

  insert into fff.logs (user_id, kind, zone, distance_mi, region_code, region_name, season_id,
                           delivery_id, extreme_id, data_version_id, logged_at, client_id)
  values (uid, p_kind, c.zone, dist, c.region_code, c.region_name, season.id,
          d.id, ex.id, dv, t, p_client_id)
  returning id into v_log;
  g := null; -- done with the point

  who := fff_private.player_name(uid);

  if p_kind = 'ping' then
    update fff.ping_deliveries set status = 'logged', log_id = v_log where id = d.id;
    streak := fff_private.recompute_streak(uid);
    if c.zone <> 'home' then
      credits := me.fries_credits + case when streak >= s.double_credit_streak then 2 else 1 end;
      while credits >= s.fries_per_credits loop
        insert into fff.extra_fries (user_id, earned_at, expires_at, earned_from_log_id)
        values (uid, t, t + s.fries_ttl, v_log);
        credits := credits - s.fries_per_credits;
        earned := earned + 1;
      end loop;
      update fff.profiles set fries_credits = credits where id = uid;
    end if;
  else
    streak := me.streak_count;
    if p_kind = 'extra_fries' then
      update fff.extra_fries set used_at = now(), used_log_id = v_log where id = fr.id;
    else
      insert into fff.extreme_ticks (user_id, extreme_id, kind, state, rank_at_claim, distance_mi, log_id)
      values (uid, ex.id, ex.kind, ex.state, ex.rank, ex.distance_mi, v_log);
    end if;
  end if;

  -- Tell friends. Home check-ins stay quiet so nobody can work out where home is.
  if p_kind = 'extreme' then
    perform fff_private.notify_friends(uid, '🍟 ' || who || ' made it very far from fries!',
      case when ex.kind = 'state'
        then who || case when late then ' ticked ' else ' just ticked ' end || coalesce((select name from fff.regions where code = 'US-' || ex.state), ex.state)
             || '''s furthest point from McDonald''s, ' || fff_private.fmt_mi(ex.distance_mi) || ' miles out.'
        else who || case when late then ' ticked Top 100 spot #' else ' just ticked Top 100 spot #' end || ex.rank || ' (' || ex.state || '), '
             || fff_private.fmt_mi(ex.distance_mi) || ' miles from the nearest McDonald''s.'
      end,
      jsonb_build_object('type', 'extreme', 'log_id', v_log));
  elsif c.zone = 'scoring' and not first_home then
    perform fff_private.notify_friends(uid, '🍟 McFarthest',
      who || case when late then ' was ' else ' is ' end || fff_private.fmt_mi(dist) || ' miles from the nearest McDonald''s.',
      jsonb_build_object('type', 'log', 'log_id', v_log));
  elsif c.zone = 'passport' then
    perform fff_private.notify_friends(uid, '🍟 McFarthest',
      who || case when late then ' was ' else ' is ' end || fff_private.fmt_mi(dist) || ' miles from the nearest McDonald''s, in ' || c.region_name || '.',
      jsonb_build_object('type', 'log', 'log_id', v_log));
  end if;

  return jsonb_build_object(
    'log_id', v_log, 'kind', p_kind, 'zone', c.zone, 'distance_mi', dist,
    'points', case when c.zone = 'scoring' then dist else 0 end,
    'region_code', c.region_code, 'region_name', c.region_name,
    'season', season.name, 'streak', streak, 'extra_fries_earned', earned,
    'logged_at', t, 'late', late);
end $$;

revoke all on function fff.submit_log(double precision, double precision, text, timestamptz, bigint, uuid, text) from public, anon;
grant execute on function fff.submit_log(double precision, double precision, text, timestamptz, bigint, uuid, text) to authenticated;
