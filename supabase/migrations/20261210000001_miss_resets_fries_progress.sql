-- Decision #57: missing a daily check-in resets progress toward the next Extra Fries (the n/5
-- on Home) to 0, the same moment it breaks the streak. Extra Fries already earned are kept.
-- Test pings and the first check-in's own window (#50) are exempt: missing those costs nothing.
-- The progress a miss took is kept on the missed window, and a late offline upload that repairs
-- that window gives it back.

alter table fff.ping_deliveries add column if not exists fries_credits_at_miss int;

create or replace function fff_private.close_ping_windows(p_now timestamptz default now())
returns int
language plpgsql set search_path = fff, extensions, public as $$
declare r record; n int := 0;
begin
  for r in
    with closed as (
      update fff.ping_deliveries d set status = 'missed',
        fries_credits_at_miss = case when d.is_test then null
          else (select p.fries_credits from fff.profiles p where p.id = d.user_id) end
      where d.status = 'open' and d.closes_at < p_now
      returning d.user_id, d.is_test
    ) select user_id, bool_or(not is_test) as real_miss from closed group by user_id
  loop
    if r.real_miss then
      update fff.profiles set fries_credits = 0 where id = r.user_id;
    end if;
    perform fff_private.recompute_streak(r.user_id);
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function fff_private.close_ping_windows(timestamptz) from public, anon, authenticated;

-- Backfill: players who missed a daily check-in after their last one that earned progress
-- start from 0 now. Home check-ins earn nothing, so they're skipped (they only pause).
update fff.profiles p set fries_credits = 0
where p.fries_credits <> 0
  and (select d.status from fff.ping_deliveries d left join fff.logs l on l.id = d.log_id
       where d.user_id = p.id and not d.is_test
         and (d.status = 'missed' or (d.status = 'logged' and l.zone is distinct from 'home'))
       order by d.local_date desc, d.opens_at desc limit 1) = 'missed';

-- Same as 20261202000002_offline_check_ins.sql, plus giving back progress on a repaired miss.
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
    -- A late upload that repairs a missed window gives back the progress the miss took (#57),
    -- unless a newer daily check-in was missed too.
    if d.status = 'missed' and coalesce(d.fries_credits_at_miss, 0) > 0 and not exists (
         select 1 from fff.ping_deliveries x where x.user_id = uid and not x.is_test
           and x.status = 'missed' and x.opens_at > d.opens_at) then
      me.fries_credits := me.fries_credits + d.fries_credits_at_miss;
      update fff.profiles set fries_credits = me.fries_credits where id = uid;
    end if;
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
