-- Re-engagement pushes (Benjamin, Dec 4). Four that the server sends; the fifth, the Top 100
-- travel nudge, lives on the phone because the server never learns where anyone is.
--
-- 1. Drop-off warning: 5 days after your last check-in (2 days before the 7-day leaderboard
--    drop-off), "2 days until you drop off the leaderboard." Daytime only, once per quiet stretch.
-- 2. Streak nudge: when today's check-in countdown has 10 minutes left and you haven't checked
--    in, "Check in now or your 5-day streak ends." Only for streaks of 3 or more.
-- 3. Weekly recap: Sunday 6 PM your time, your rank, your points and who's just ahead.
-- 4. Season countdown: once, when 7 days are left in the season (10 AM your time or later).
--
-- Each one is sent at most once (fff_private.nudges_sent), runs from the minutely job, and a
-- failure in one never stops the pings. Set a game_settings value below to null to turn that
-- nudge off.

alter table fff.game_settings
  add column if not exists dropoff_warn_days int default 2,             -- days left when warned
  add column if not exists streak_nudge_before interval default '10 minutes',
  add column if not exists streak_nudge_min int default 3,
  add column if not exists recap_local_dow int default 0,               -- 0 = Sunday
  add column if not exists recap_local_time time default '18:00',
  add column if not exists season_countdown_before interval default '7 days',
  add column if not exists season_countdown_local_time time default '10:00',
  add column if not exists nudge_day_start time default '09:00',        -- no nudges at night
  add column if not exists nudge_day_end time default '21:00';

create table if not exists fff_private.nudges_sent (
  user_id uuid not null references fff.profiles (id) on delete cascade,
  kind text not null,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, kind, key)
);
alter table fff_private.nudges_sent enable row level security;  -- no policies: only the jobs read it
revoke all on fff_private.nudges_sent from public, anon, authenticated;

-- The global season board as the app shows it: players still on the board (checked in within
-- 7 days), with scoring points this season since board_since, ranked by points.
create or replace function fff_private.board_ranks()
returns table (user_id uuid, points numeric, rank bigint)
language sql stable security definer set search_path = fff, extensions, public as $$
  with s as (select * from fff.game_settings limit 1),
  t as (
    select l.user_id, sum(l.points) as points
    from fff.logs l, s
    where l.zone = 'scoring' and l.season_id = (fff_private.season_for(now())).id
      and l.logged_at >= coalesce(s.board_since, '-infinity'::timestamptz)
    group by l.user_id
  )
  select t.user_id, t.points, rank() over (order by t.points desc)
  from t, s
  where fff_private.on_board(t.user_id)
    and (select count(*) from fff_private.friend_ids(t.user_id)) >= s.global_min_friends
$$;

-- "Sam is 37 pts ahead of you." / "Sam is 12 pts behind you." / null when there's nobody.
create or replace function fff_private.board_neighbor(p_user uuid) returns text
language sql stable security definer set search_path = fff, extensions, public as $$
  with r as (select * from fff_private.board_ranks()),
  me as (select * from r where r.user_id = p_user),
  ahead as (select r.user_id, r.points from r, me where r.points > me.points
            order by r.points, fff_private.player_name(r.user_id) limit 1),
  behind as (select r.user_id, r.points from r, me where r.points <= me.points and r.user_id <> p_user
             order by r.points desc, fff_private.player_name(r.user_id) limit 1)
  select coalesce(
    (select fff_private.player_name(a.user_id) || ' is ' || ceil(a.points - me.points) || ' pts ahead of you.'
       from ahead a, me),
    (select fff_private.player_name(b.user_id) || ' is ' || ceil(me.points - b.points) || ' pts behind you.'
       from behind b, me))
$$;

-- 1. Drop-off warning.
create or replace function fff_private.warn_dropoff(p_now timestamptz default now()) returns int
language plpgsql set search_path = fff, extensions, public as $$
declare s fff.game_settings := fff_private.settings(); n int;
begin
  if s.board_inactive_days is null or s.dropoff_warn_days is null then return 0; end if;
  with last as (
    select l.user_id, max(l.logged_at) as last_at from fff.logs l group by l.user_id
  ), due as (
    select p.id as user_id, last.last_at,
           ceil(extract(epoch from last.last_at + make_interval(days => s.board_inactive_days) - p_now) / 86400)::int
             as days_left
    from last join fff.profiles p on p.id = last.user_id
    where last.last_at > p_now - make_interval(days => s.board_inactive_days)
      and last.last_at <= p_now - make_interval(days => s.board_inactive_days - s.dropoff_warn_days)
      and (p_now at time zone p.time_zone)::time between s.nudge_day_start and s.nudge_day_end
      and exists (select 1 from fff.logs l
                  where l.user_id = p.id and l.zone = 'scoring'
                    and l.season_id = (fff_private.season_for(p_now)).id
                    and l.logged_at >= coalesce(s.board_since, '-infinity'::timestamptz))
      and (select count(*) from fff_private.friend_ids(p.id)) >= s.global_min_friends
  ), ins as (
    insert into fff_private.nudges_sent (user_id, kind, key)
    select user_id, 'dropoff', extract(epoch from last_at)::text from due
    on conflict do nothing
    returning user_id
  ), o as (
    insert into fff.outbox (user_id, title, body, data)
    select due.user_id, '🍟 McFarthest',
           case when due.days_left <= 1 then 'A day until you drop off the leaderboard.'
                else due.days_left || ' days until you drop off the leaderboard.' end
             || ' Check in to stay on it.',
           jsonb_build_object('type', 'dropoff')
    from due join ins on ins.user_id = due.user_id
    returning 1
  ) select count(*) into n from o;
  return n;
end $$;

-- 2. Streak nudge. A check-in saved with no service and not uploaded yet still gets it.
create or replace function fff_private.nudge_streaks(p_now timestamptz default now()) returns int
language plpgsql set search_path = fff, extensions, public as $$
declare s fff.game_settings := fff_private.settings(); n int;
begin
  if s.streak_nudge_before is null or s.streak_nudge_min is null then return 0; end if;
  with due as (
    select d.id, d.user_id, p.streak_count
    from fff.ping_deliveries d join fff.profiles p on p.id = d.user_id
    where d.status = 'open' and not d.is_test
      and d.closes_at > p_now and d.closes_at <= p_now + s.streak_nudge_before
      and p.streak_count >= s.streak_nudge_min
  ), ins as (
    insert into fff_private.nudges_sent (user_id, kind, key)
    select user_id, 'streak', id::text from due
    on conflict do nothing
    returning user_id, key
  ), o as (
    insert into fff.outbox (user_id, title, body, data)
    select due.user_id,
           '🔥 ' || round(extract(epoch from s.streak_nudge_before) / 60) || ' minutes left!',
           'Check in now or your ' || due.streak_count || '-day streak ends.',
           jsonb_build_object('type', 'streak', 'delivery_id', due.id)
    from due join ins on ins.key = due.id::text
    returning 1
  ) select count(*) into n from o;
  return n;
end $$;

-- 3. Weekly recap, for everyone on the board.
create or replace function fff_private.send_recaps(p_now timestamptz default now()) returns int
language plpgsql set search_path = fff, extensions, public as $$
declare s fff.game_settings := fff_private.settings(); n int;
begin
  if s.recap_local_dow is null or s.recap_local_time is null then return 0; end if;
  with due as (
    select r.user_id, r.points, r.rank, (p_now at time zone p.time_zone)::date as local_date
    from fff_private.board_ranks() r join fff.profiles p on p.id = r.user_id
    where extract(dow from p_now at time zone p.time_zone) = s.recap_local_dow
      and (p_now at time zone p.time_zone)::time >= s.recap_local_time
      and (p_now at time zone p.time_zone)::time < s.recap_local_time + interval '1 hour'
  ), ins as (
    insert into fff_private.nudges_sent (user_id, kind, key)
    select user_id, 'recap', local_date::text from due
    on conflict do nothing
    returning user_id
  ), o as (
    insert into fff.outbox (user_id, title, body, data)
    select due.user_id, '🍟 Your week on McFarthest',
           'You''re #' || due.rank || ' this season with ' || round(due.points) || ' pts.'
             || coalesce(' ' || fff_private.board_neighbor(due.user_id), ''),
           jsonb_build_object('type', 'recap')
    from due join ins on ins.user_id = due.user_id
    returning 1
  ) select count(*) into n from o;
  return n;
end $$;

-- 4. Season countdown, for everyone who scored this season (on the board or not).
create or replace function fff_private.season_countdown(p_now timestamptz default now()) returns int
language plpgsql set search_path = fff, extensions, public as $$
declare s fff.game_settings := fff_private.settings(); cur fff.seasons; n int; days int;
begin
  if s.season_countdown_before is null or s.season_countdown_local_time is null then return 0; end if;
  cur := fff_private.season_for(p_now);
  if p_now < cur.ends_at - s.season_countdown_before or p_now >= cur.ends_at then return 0; end if;
  days := ceil(extract(epoch from cur.ends_at - p_now) / 86400)::int;
  with players as (
    select distinct l.user_id from fff.logs l
    where l.zone = 'scoring' and l.season_id = cur.id
      and l.logged_at >= coalesce(s.board_since, '-infinity'::timestamptz)
  ), due as (
    select p.id as user_id, r.rank
    from players pl join fff.profiles p on p.id = pl.user_id
    left join fff_private.board_ranks() r on r.user_id = p.id
    where (p_now at time zone p.time_zone)::time between s.season_countdown_local_time and s.nudge_day_end
      and (select count(*) from fff_private.friend_ids(p.id)) >= s.global_min_friends
  ), ins as (
    insert into fff_private.nudges_sent (user_id, kind, key)
    select user_id, 'season_end', cur.id::text from due
    on conflict do nothing
    returning user_id
  ), o as (
    insert into fff.outbox (user_id, title, body, data)
    select due.user_id, '🏁 ' || days || ' days left in ' || cur.name,
           case when due.rank is null then 'Check in to get back on the leaderboard before the season ends.'
                when due.rank = 1 then 'You''re #1. Hold on to it.'
                  || coalesce(' ' || fff_private.board_neighbor(due.user_id), '')
                else 'You''re #' || due.rank || '. Every check-in still counts.'
                  || coalesce(' ' || fff_private.board_neighbor(due.user_id), '') end,
           jsonb_build_object('type', 'season_end', 'season_id', cur.id)
    from due join ins on ins.user_id = due.user_id
    returning 1
  ) select count(*) into n from o;
  return n;
end $$;

-- Same as 20261112000002_game.sql, plus the four nudges, each unable to break the rest.
create or replace function fff_private.run_minutely() returns void
language plpgsql set search_path = fff, extensions, public as $$
begin
  perform fff_private.close_ping_windows();
  perform fff_private.schedule_pings();
  perform fff_private.warn_expiring_fries();
  begin perform fff_private.nudge_streaks();
  exception when others then raise warning 'nudge_streaks failed: %', sqlerrm; end;
  begin perform fff_private.warn_dropoff();
  exception when others then raise warning 'warn_dropoff failed: %', sqlerrm; end;
  begin perform fff_private.send_recaps();
  exception when others then raise warning 'send_recaps failed: %', sqlerrm; end;
  begin perform fff_private.season_countdown();
  exception when others then raise warning 'season_countdown failed: %', sqlerrm; end;
end $$;

revoke all on function fff_private.board_ranks(), fff_private.board_neighbor(uuid),
  fff_private.warn_dropoff(timestamptz), fff_private.nudge_streaks(timestamptz),
  fff_private.send_recaps(timestamptz), fff_private.season_countdown(timestamptz)
  from public, anon, authenticated;
