-- Inactive players drop off the leaderboard (Benjamin, Dec 2): anyone with no check-in in
-- the last 7 days is left off the board until they check in again.
--
-- - "Check-in" means any log: scoring, home zone, Passport, or an Extra Fries one.
-- - "7 days" means 7 x 24 hours since their latest check-in.
-- - Nothing is deleted or reset: their season points still count, so they come back at
--   their full total with their next check-in.
-- - You always see your own row (as before); my_status.on_board tells the app whether
--   others can see you, so it can say you're off the board.
-- - game_settings.board_inactive_days (default 7) sets the gap; null turns the rule off.

alter table fff.game_settings add column if not exists board_inactive_days int default 7
  check (board_inactive_days is null or board_inactive_days > 0);

-- True when this player has checked in recently enough to be on the board.
create or replace function fff_private.on_board(p_user uuid) returns boolean
language sql stable security definer set search_path = fff, public as $$
  select case
    when (select board_inactive_days from fff.game_settings limit 1) is null then true
    else exists (select 1 from fff.logs l
                 where l.user_id = p_user
                   and l.logged_at > now() - make_interval(days => (select board_inactive_days from fff.game_settings limit 1)))
  end
$$;

revoke all on function fff_private.on_board(uuid) from public;
grant execute on function fff_private.on_board(uuid) to service_role;

-- Same as 20261201000001_board_since.sql, plus: other players show only while on the board.
create or replace function fff.leaderboard(p_scope text default 'friends', p_period text default 'season',
                                              p_limit int default 100)
returns table (rank bigint, user_id uuid, display_name text, points numeric, logs bigint, is_me boolean)
language sql stable security definer set search_path = fff, extensions, public as $$
  with season as (select (fff_private.season_for(now())).id as id),
  players as (
    select p.id from fff.profiles p
    where case p_scope
      when 'friends' then p.id = auth.uid() or p.id in (select fff_private.friend_ids(auth.uid()))
      when 'global' then (select count(*) from fff_private.friend_ids(p.id))
                         >= (select global_min_friends from fff.game_settings limit 1)
      else false end
      and (p.id = auth.uid() or fff_private.on_board(p.id))
  ),
  totals as (
    select pl.id, coalesce(sum(l.points), 0) as points, count(l.id) filter (where l.zone = 'scoring') as logs
    from players pl
    left join fff.logs l on l.user_id = pl.id and l.zone = 'scoring'
      and (p_period = 'all' or l.season_id = (select id from season))
      and l.logged_at >= coalesce((select board_since from fff.game_settings limit 1), '-infinity'::timestamptz)
    group by pl.id
    having p_scope <> 'global' or count(l.id) > 0 or pl.id = auth.uid()
  ),
  ranked as (
    select rank() over (order by t.points desc) as rank, t.id, fff_private.player_name(t.id) as name,
           t.points, t.logs, t.id = auth.uid() as is_me
    from totals t
  )
  select * from ranked where ranked.rank <= p_limit or ranked.is_me order by ranked.rank, ranked.name
$$;

-- Same as 20261130000006_first_check_in_extra_minute.sql, plus on_board.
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
    'all_time_points', coalesce((select sum(l.points) from fff.logs l where l.user_id = me.id), 0),
    'on_board', fff_private.on_board(me.id),
    'board_inactive_days', s.board_inactive_days
  )
  from me, s
$$;
