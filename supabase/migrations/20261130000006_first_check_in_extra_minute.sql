-- The first check-in is an extra, one-minute check-in (Decision #50, replaces #47's
-- "it's that day's check-in"). The first time a new player lands on Home the app opens
-- it on the spot. It has its own window that closes after one minute, separate from the
-- daily 1:20 PM window: take it or let it run out, the next 1:20 PM still comes. When
-- taken it counts like any check-in: points, streak and Extra Fries progress.
--
-- How it's stored: a ping_deliveries row with is_test = true (so it never collides with
-- the one-real-window-per-day index or the 1:20 PM scheduler's ON CONFLICT) and
-- first_check_in = 'real' | 'rehearsal'. 'real' counts toward the streak once logged;
-- 'rehearsal' is a tester re-running onboarding and behaves like a test ping.
set search_path = fff, extensions, public;

alter table fff.ping_deliveries add column if not exists first_check_in text
  check (first_check_in in ('real', 'rehearsal'));

-- Due = the card should show: either not offered yet since onboarding (and no check-in
-- since), or its one-minute window is open right now and not taken. Once the minute is
-- up it's false, and Home goes back to the countdown to the next check-in.
create or replace function fff_private.first_check_in_due(p_user uuid) returns boolean
language sql stable set search_path = fff, extensions, public as $$
  select p.onboarded_at is not null and (
      (not exists (select 1 from fff.ping_deliveries d where d.user_id = p.id
                   and d.first_check_in is not null and d.opens_at >= p.onboarded_at)
       and not exists (select 1 from fff.logs l
                       where l.user_id = p.id and l.kind = 'ping' and l.logged_at >= p.onboarded_at))
   or exists (select 1 from fff.ping_deliveries d where d.user_id = p.id
              and d.first_check_in is not null and d.status = 'open' and d.log_id is null
              and now() between d.opens_at and d.closes_at))
  from fff.profiles p where p.id = p_user
$$;

create or replace function fff.open_first_check_in()
returns jsonb
language plpgsql security definer set search_path = fff, extensions, public as $$
declare
  uid uuid := auth.uid();
  me fff.profiles;
  d fff.ping_deliveries;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select * into me from fff.profiles where id = uid for update;

  -- Already open (called twice): use it.
  select * into d from fff.ping_deliveries
    where user_id = uid and first_check_in is not null and status = 'open' and log_id is null
      and now() between opens_at and closes_at
    order by opens_at desc limit 1;

  if d.id is null then
    if not coalesce(fff_private.first_check_in_due(uid), false) then
      raise exception 'no_first_check_in' using errcode = 'P0001';
    end if;
    insert into fff.ping_deliveries (user_id, local_date, time_zone, opens_at, closes_at, is_test, first_check_in)
    values (uid, (now() at time zone me.time_zone)::date, me.time_zone, now(), now() + interval '1 minute', true,
            -- Anyone who has checked in before is a tester re-running onboarding.
            case when exists (select 1 from fff.logs l where l.user_id = uid and l.kind = 'ping')
                 then 'rehearsal' else 'real' end)
    returning * into d;
  end if;

  return jsonb_build_object('id', d.id, 'opens_at', d.opens_at, 'closes_at', d.closes_at);
end $$;

revoke all on function fff.open_first_check_in() from public, anon;
grant execute on function fff.open_first_check_in() to authenticated;
revoke all on function fff_private.first_check_in_due(uuid) from public, anon, authenticated;

-- Streak: real daily windows as before, plus a taken first check-in (a missed one doesn't
-- break anything). On a day with both, both count.
create or replace function fff_private.recompute_streak(p_user uuid) returns int
language plpgsql set search_path = fff, extensions, public as $$
declare r record; n int := 0;
begin
  for r in
    select d.status, l.zone from fff.ping_deliveries d
    left join fff.logs l on l.id = d.log_id
    where d.user_id = p_user and d.status <> 'open'
      and (not d.is_test or (d.first_check_in = 'real' and d.status = 'logged'))
    order by d.local_date desc, d.opens_at desc
  loop
    exit when r.status = 'missed';
    if r.zone is distinct from 'home' then n := n + 1; end if;
  end loop;
  update fff.profiles set streak_count = n, best_streak = greatest(best_streak, n) where id = p_user;
  return n;
end $$;

-- Same as 20261130000005_first_check_in_scores_at_home.sql, but the home exemption keys
-- off the first check-in's own window.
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
  -- Decided by its own window now: once it's open, first_check_in_due is false.
  if p_kind = 'ping' and c.zone = 'home' and d.first_check_in is not null then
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

-- Same as 20261130000004_first_check_in.sql, but today_logged only counts real daily
-- windows, so a first check-in (or a test ping) doesn't push the next one to tomorrow.
create or replace function fff.my_status()
returns jsonb language sql stable security definer set search_path = fff, extensions, public as $$
  with me as (select * from fff.profiles where id = auth.uid()),
       s as (select * from fff.game_settings limit 1)
  select jsonb_build_object(
    'user_id', me.id,
    'username', me.username,
    'display_name', me.display_name,
    'time_zone', me.time_zone,
    'onboarded', me.onboarded_at is not null,
    'is_tester', coalesce(me.is_tester, false),
    'has_home', me.home_point is not null,
    'home_locked_until', (select ends_at from fff.seasons where id = me.home_season_id),
    'streak', me.streak_count,
    'best_streak', me.best_streak,
    'fries_credits', me.fries_credits,
    'fries_per', s.fries_per_credits,
    'double_credit_streak', s.double_credit_streak,
    'friend_count', (select count(*) from fff_private.friend_ids(me.id)),
    'global_min_friends', s.global_min_friends,
    'ping_local_time', to_char(s.ping_local_time, 'HH24:MI'),
    'open_ping', (select jsonb_build_object('id', d.id, 'opens_at', d.opens_at, 'closes_at', d.closes_at)
                  from fff.ping_deliveries d
                  where d.user_id = me.id and d.status = 'open' and now() between d.opens_at and d.closes_at
                  order by d.opens_at desc limit 1),
    'today_logged', exists (select 1 from fff.ping_deliveries d where d.user_id = me.id
                            and d.local_date = (now() at time zone me.time_zone)::date and d.status = 'logged'
                            and not d.is_test),
    'first_check_in_due', coalesce(fff_private.first_check_in_due(me.id), false),
    'extra_fries', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'earned_at', f.earned_at, 'expires_at', f.expires_at)
                                   order by f.expires_at)
                             from fff.extra_fries f
                             where f.user_id = me.id and f.used_at is null and f.expires_at > now()), '[]'::jsonb),
    'season', (select jsonb_build_object('id', x.id, 'name', x.name, 'ends_at', x.ends_at) from fff_private.season_for(now()) x),
    'season_points', coalesce((select sum(l.points) from fff.logs l
                               where l.user_id = me.id and l.season_id = (fff_private.season_for(now())).id), 0),
    'all_time_points', coalesce((select sum(l.points) from fff.logs l where l.user_id = me.id), 0)
  )
  from me, s
$$;
