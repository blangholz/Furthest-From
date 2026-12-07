-- Season countdown at 4 weeks, 2 weeks and 1 week (Benjamin, Dec 7). Replaces the single 7-day
-- countdown from 20261204000002_nudges.sql.
--
-- On the day that is 28, 14 and 7 days before the season ends (season time zone, Pacific), from
-- 10 AM in each player's own time, everyone who scored this season hears where they stand:
--   🏁 2 weeks left in Winter 2026-27
--   You're #4. Sam is 9.6 pts ahead of you. Check in more than 9.6 miles from a McDonald's to
--   pass them and move up to #3.
-- The "check in more than X miles" line is for when the next spot up is within
-- season_countdown_close_pts points (15 by default). Further back it's the old copy:
-- "You're #4. Every check-in still counts. Sam is 37 pts ahead of you."
-- Each countdown day is sent at most once per player. If the job is down for that whole day the
-- message is skipped, never sent late.
-- Set season_countdown_days to null to turn it off; season_countdown_before is no longer used.

alter table fff.game_settings
  add column if not exists season_countdown_days int[] default '{28,14,7}',
  add column if not exists season_countdown_close_pts numeric default 15;

-- What the countdown would send at p_now, without sending it (also handy for a dry run).
create or replace function fff_private.season_countdown_due(p_now timestamptz default now())
returns table (user_id uuid, nudge_key text, season_id int, days_left int, title text, body text)
language plpgsql set search_path = fff, extensions, public as $$
#variable_conflict use_column
declare
  s fff.game_settings := fff_private.settings();
  cur fff.seasons;
  tz text;
  d int;
  left_txt text;
begin
  if s.season_countdown_days is null or s.season_countdown_local_time is null then return; end if;
  cur := fff_private.season_for(p_now);
  tz := s.season_time_zone;
  foreach d in array s.season_countdown_days loop
    -- The whole local day d days before the end, so the DST change in early November is handled.
    continue when p_now < ((cur.ends_at at time zone tz) - make_interval(days => d)) at time zone tz
               or p_now >= ((cur.ends_at at time zone tz) - make_interval(days => d - 1)) at time zone tz;
    left_txt := case when d = 7 then '1 week' when d % 7 = 0 then (d / 7) || ' weeks'
                     when d = 1 then '1 day' else d || ' days' end;
    return query
    with r as (select * from fff_private.board_ranks()),
    players as (
      select distinct l.user_id as uid from fff.logs l
      where l.zone = 'scoring' and l.season_id = cur.id
        and l.logged_at >= coalesce(s.board_since, '-infinity'::timestamptz)
    )
    select p.id, cur.id::text || ':' || d, cur.id, d,
           '🏁 ' || left_txt || ' left in ' || cur.name,
           case when me.rank is null then 'Check in to get back on the leaderboard before the season ends.'
                when me.rank = 1 then 'You''re #1. Hold on to it.'
                  || coalesce(' ' || fff_private.board_neighbor(p.id), '')
                when up.points - me.points <= coalesce(s.season_countdown_close_pts, -1) then
                  'You''re #' || me.rank || '. ' || fff_private.player_name(up.uid) || ' is '
                  || trim_scale(ceil((up.points - me.points) * 10) / 10) || ' pts ahead of you. Check in more than '
                  || trim_scale(ceil((up.points - me.points) * 10) / 10) || ' miles from a McDonald''s to pass them'
                  || ' and move up to #' || up.rank || '.'
                else 'You''re #' || me.rank || '. Every check-in still counts.'
                  || coalesce(' ' || fff_private.board_neighbor(p.id), '') end
    from players pl
    join fff.profiles p on p.id = pl.uid
    left join r me on me.user_id = p.id
    left join lateral (
      select r2.user_id as uid, r2.points, r2.rank from r r2
      where r2.points > me.points
      order by r2.points, fff_private.player_name(r2.user_id) limit 1
    ) up on true
    where (p_now at time zone p.time_zone)::time between s.season_countdown_local_time and s.nudge_day_end
      and (select count(*) from fff_private.friend_ids(p.id)) >= s.global_min_friends;
  end loop;
end $$;

create or replace function fff_private.season_countdown(p_now timestamptz default now()) returns int
language plpgsql set search_path = fff, extensions, public as $$
declare n int;
begin
  with due as (select * from fff_private.season_countdown_due(p_now)),
  ins as (
    insert into fff_private.nudges_sent (user_id, kind, key)
    select due.user_id, 'season_end', due.nudge_key from due
    on conflict do nothing
    returning nudges_sent.user_id, nudges_sent.key
  ), o as (
    insert into fff.outbox (user_id, title, body, data)
    select due.user_id, due.title, due.body,
           jsonb_build_object('type', 'season_end', 'season_id', due.season_id, 'days_left', due.days_left)
    from due join ins on ins.user_id = due.user_id and ins.key = due.nudge_key
    returning 1
  ) select count(*) into n from o;
  return n;
end $$;

revoke all on function fff_private.season_countdown_due(timestamptz), fff_private.season_countdown(timestamptz)
  from public, anon, authenticated;
