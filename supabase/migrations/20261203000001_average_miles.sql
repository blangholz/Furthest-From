-- Average miles per check-in (Benjamin, Dec 3): on the Me screen, under season and
-- all-time points, show the average distance from McDonald's per check-in.
--
-- - my_status gains season_check_ins and all_time_check_ins: how many scoring check-ins
--   (the ones that earn points) you have this season and in all. The app divides your
--   points by these. Home check-ins score zero and Passport ones don't score, so they're
--   left out, or they'd pull the average toward zero.
-- - Nothing else changes; the app hides the averages on a server without these fields.

-- Same as 20261202000001_board_inactive.sql, plus the two counts.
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
    -- Scoring check-ins, the ones that earn points: average miles = points / check-ins.
    'season_check_ins', (select count(*) from fff.logs l where l.user_id = me.id and l.zone = 'scoring'
                         and l.season_id = (fff_private.season_for(now())).id),
    'all_time_check_ins', (select count(*) from fff.logs l where l.user_id = me.id and l.zone = 'scoring'),
    'on_board', fff_private.on_board(me.id),
    'board_inactive_days', s.board_inactive_days
  )
  from me, s
$$;
