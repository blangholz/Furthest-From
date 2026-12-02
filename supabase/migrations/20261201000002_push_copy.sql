-- Push notification copy from Ben's edit pass (Dec 1, 2026), made on the push copy page.
-- Only titles and bodies change; each function is otherwise a copy of its latest version:
-- schedule_pings (20261126000002, which this replaces), submit_log (20261130000006),
-- request_friend / respond_friend / accept_invite (20261112000003).
-- Unchanged: Extra Fries expiring, friend check-in, friend passport check-in.
set search_path = fff, extensions, public;

create or replace function fff_private.schedule_pings(p_now timestamptz default now())
returns int
language plpgsql set search_path = fff, extensions, public as $$
declare s fff.game_settings := fff_private.settings(); n int;
begin
  with due as (
    select p.id, p.time_zone, (p_now at time zone p.time_zone)::date as local_date
    from fff.profiles p
    where p.onboarded_at is not null
      and (p_now at time zone p.time_zone)::time >= s.ping_local_time
      and (p_now at time zone p.time_zone)::time < s.ping_local_time + s.ping_window
  ), ins as (
    insert into fff.ping_deliveries (user_id, local_date, time_zone, opens_at, closes_at)
    select id, local_date, time_zone,
           (local_date + s.ping_local_time) at time zone time_zone,
           ((local_date + s.ping_local_time) at time zone time_zone) + s.ping_window
    from due
    on conflict (user_id, local_date) where not is_test do nothing
    returning user_id, closes_at
  ), sent as (
    insert into fff.outbox (user_id, title, body, data)
    select user_id, '🍟 Time to Check-In!', 'How far are you from a McDonald''s? You have an hour to check in.',
           jsonb_build_object('type', 'ping', 'closes_at', closes_at)
    from ins
    returning 1
  )
  select count(*) into n from sent;
  return n;
end $$;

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
    perform fff_private.notify_friends(uid, '🍟 ' || who || ' made it very far from fries!',
      case when ex.kind = 'state'
        then who || ' just ticked ' || coalesce((select name from fff.regions where code = 'US-' || ex.state), ex.state)
             || '''s furthest point from McDonald''s, ' || fff_private.fmt_mi(ex.distance_mi) || ' miles out.'
        else who || ' just ticked Top 100 spot #' || ex.rank || ' (' || ex.state || '), '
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

create or replace function fff.request_friend(p_username text)
returns text language plpgsql security definer set search_path = fff, extensions, public as $$
declare uid uuid := auth.uid(); other uuid; p record; f fff.friendships;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select id into other from fff.profiles where username = lower(trim(leading '@' from p_username));
  if other is null then raise exception 'no_such_user' using errcode = 'P0001'; end if;
  if other = uid then raise exception 'cannot_friend_self' using errcode = 'P0001'; end if;
  select * into p from fff_private.pair(uid, other);
  select * into f from fff.friendships where user_a = p.lo and user_b = p.hi for update;
  if f.user_a is null then
    insert into fff.friendships (user_a, user_b, requested_by) values (p.lo, p.hi, uid);
    perform fff_private.notify(other, fff_private.player_name(uid) || ' wants to be friends on McFarthest.',
      'Add ' || fff_private.player_name(uid) || ' as a friend to compete against them on the leaderboard.', jsonb_build_object('type', 'friend_request'));
    return 'requested';
  elsif f.status = 'pending' and f.requested_by <> uid then
    update fff.friendships set status = 'accepted', accepted_at = now() where user_a = p.lo and user_b = p.hi;
    perform fff_private.notify(other, fff_private.player_name(uid) || ' accepted your friend request.',
      'They will now show up on your leaderboard.', jsonb_build_object('type', 'friend_accepted'));
    return 'accepted';
  end if;
  return f.status;
end $$;

create or replace function fff.respond_friend(p_other uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = fff, extensions, public as $$
declare uid uuid := auth.uid(); p record;
begin
  select * into p from fff_private.pair(uid, p_other);
  if p_accept then
    update fff.friendships set status = 'accepted', accepted_at = now()
    where user_a = p.lo and user_b = p.hi and status = 'pending' and requested_by <> uid;
    if found then
      perform fff_private.notify(p_other, fff_private.player_name(uid) || ' accepted your friend request.',
        'They will now show up on your leaderboard.', jsonb_build_object('type', 'friend_accepted'));
    end if;
  else
    delete from fff.friendships where user_a = p.lo and user_b = p.hi and status = 'pending';
  end if;
end $$;

create or replace function fff.accept_invite(p_code text)
returns jsonb language plpgsql security definer set search_path = fff, extensions, public as $$
declare uid uuid := auth.uid(); inv fff.invites; p record;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select * into inv from fff.invites where code = lower(p_code);
  if inv.code is null then raise exception 'bad_invite' using errcode = 'P0001'; end if;
  if inv.inviter = uid then return jsonb_build_object('status', 'own_invite'); end if;
  select * into p from fff_private.pair(uid, inv.inviter);
  insert into fff.friendships (user_a, user_b, requested_by, status, accepted_at)
  values (p.lo, p.hi, inv.inviter, 'accepted', now())
  on conflict (user_a, user_b) do update set status = 'accepted', accepted_at = coalesce(fff.friendships.accepted_at, now());
  update fff.invites set uses = uses + 1 where code = inv.code;
  perform fff_private.notify(inv.inviter, '🍟 ' || fff_private.player_name(uid) || ' joined McFarthest.',
    'They joined from your invite.', jsonb_build_object('type', 'friend_accepted'));
  return jsonb_build_object('status', 'accepted', 'friend', fff_private.player_name(inv.inviter));
end $$;
