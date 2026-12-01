-- The first check-in after onboarding scores full points and counts toward the streak even
-- inside the home zone (Decision #48): most players make it standing at home, right after
-- setting the pin. It is stored as a scoring check-in; friends aren't notified about it,
-- so it never hints where home is.
-- Same as 20261112000002_game.sql, plus first_home.
create or replace function fff.submit_log(
  p_lat double precision,
  p_lon double precision,
  p_kind text default 'ping',
  p_logged_at timestamptz default null,
  p_extreme_id bigint default null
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
begin
  if uid is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if p_kind not in ('ping', 'extra_fries', 'extreme') then raise exception 'bad_kind' using errcode = '22023'; end if;
  if t > now() + interval '2 minutes' then t := now(); end if;
  if t < now() - s.late_upload_grace then raise exception 'too_late' using errcode = 'P0001'; end if;

  select * into me from fff.profiles where id = uid for update;

  if p_kind = 'ping' then
    select * into d from fff.ping_deliveries
      where user_id = uid and log_id is null and status in ('open', 'missed')
        and t between opens_at and closes_at
      order by opens_at desc limit 1 for update;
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
  if p_kind = 'ping' and c.zone = 'home' and coalesce(fff_private.first_check_in_due(uid), false) then
    c.zone := 'scoring';
    first_home := true;
  end if;
  season := fff_private.season_for(t);
  select max(id) into dv from fff.data_versions;

  insert into fff.logs (user_id, kind, zone, distance_mi, region_code, region_name, season_id,
                           delivery_id, extreme_id, data_version_id, logged_at)
  values (uid, p_kind, c.zone, dist, c.region_code, c.region_name, season.id,
          d.id, ex.id, dv, t)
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
    perform fff_private.notify_friends(uid, '🍟 ' || who || ' made it!',
      case when ex.kind = 'state'
        then who || ' reached ' || coalesce((select name from fff.regions where code = 'US-' || ex.state), ex.state)
             || '''s furthest point from McDonald''s, ' || fff_private.fmt_mi(ex.distance_mi) || ' miles out.'
        else who || ' reached Top 100 spot #' || ex.rank || ' (' || ex.state || '), '
             || fff_private.fmt_mi(ex.distance_mi) || ' miles from the nearest McDonald''s.'
      end,
      jsonb_build_object('type', 'extreme', 'log_id', v_log));
  elsif c.zone = 'scoring' and not first_home then
    perform fff_private.notify_friends(uid, '🍟 McFarthest',
      who || ' is ' || fff_private.fmt_mi(dist) || ' miles from the nearest McDonald''s.',
      jsonb_build_object('type', 'log', 'log_id', v_log));
  elsif c.zone = 'passport' then
    perform fff_private.notify_friends(uid, '🍟 McFarthest',
      who || ' is ' || fff_private.fmt_mi(dist) || ' miles from the nearest McDonald''s, in ' || c.region_name || '.',
      jsonb_build_object('type', 'log', 'log_id', v_log));
  end if;

  return jsonb_build_object(
    'log_id', v_log, 'kind', p_kind, 'zone', c.zone, 'distance_mi', dist,
    'points', case when c.zone = 'scoring' then dist else 0 end,
    'region_code', c.region_code, 'region_name', c.region_name,
    'season', season.name, 'streak', streak, 'extra_fries_earned', earned,
    'logged_at', t);
end $$;
