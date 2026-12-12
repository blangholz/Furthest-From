-- Re-engagement nudges: streak, drop-off warning, Sunday recap, season countdown (4, 2, 1 weeks).
begin;
select plan(28);

\set ana '''00000000-0000-0000-0000-00000000000a'''
\set ben '''00000000-0000-0000-0000-00000000000b'''
\set cy  '''00000000-0000-0000-0000-00000000000c'''

select fff.t_admin();
delete from fff.outbox;
delete from fff.logs;
delete from fff.ping_deliveries;
update fff.game_settings set global_min_friends = 0, board_since = null,
  nudge_day_start = '00:00', nudge_day_end = '23:59:59';
update fff.profiles set time_zone = 'UTC', streak_count = 0;
create temporary table season as select (fff_private.season_for(now())).id as id;
create function pg_temp.n(u uuid, t text) returns bigint language sql as
  $$ select count(*) from fff.outbox where user_id = u and data ->> 'type' = t $$;
create function pg_temp.body(u uuid, t text) returns text language sql as
  $$ select body from fff.outbox where user_id = u and data ->> 'type' = t order by id desc limit 1 $$;

-- Streak nudge: 10 minutes before today's countdown hits 0, streaks of 3 or more only.
update fff.profiles set streak_count = 4 where id = :ana;
update fff.profiles set streak_count = 2 where id = :ben;
update fff.profiles set streak_count = 9 where id = :cy;
insert into fff.ping_deliveries (user_id, local_date, time_zone, opens_at, closes_at) values
  (:ana, current_date, 'UTC', now() - interval '52 minutes', now() + interval '8 minutes'),
  (:ben, current_date, 'UTC', now() - interval '52 minutes', now() + interval '8 minutes'),
  (:cy,  current_date, 'UTC', now() - interval '30 minutes', now() + interval '30 minutes');
select is(fff_private.nudge_streaks(), 1, 'one player is inside the last 10 minutes with a 3+ streak');
select is(pg_temp.body(:ana, 'streak'), 'Check in now or your 4-day streak ends.', 'it names the streak');
select is((select title from fff.outbox where user_id = :ana and data ->> 'type' = 'streak'),
  '🔥 10 minutes left!', 'and the minutes left');
select is(pg_temp.n(:ben, 'streak'), 0::bigint, 'a 2-day streak gets no nudge');
select is(pg_temp.n(:cy, 'streak'), 0::bigint, '30 minutes left is too early');
select is(fff_private.nudge_streaks(), 0, 'each countdown is nudged once');
update fff.ping_deliveries set status = 'logged' where user_id = :cy;
select is(fff_private.nudge_streaks(now() + interval '25 minutes'), 0, 'checked in already: no nudge');

-- Drop-off warning: 5 days quiet, 2 days before the 7-day drop-off.
insert into fff.logs (user_id, kind, zone, distance_mi, season_id, logged_at) values
  (:ana, 'ping', 'scoring', 100, (select id from season), now() - interval '5 days 12 hours'),
  (:ben, 'ping', 'scoring', 60,  (select id from season), now() - interval '3 days'),
  (:cy,  'ping', 'scoring', 300, (select id from season), now() - interval '8 days');
select is(fff_private.warn_dropoff(), 1, 'only the 5-day-quiet player is warned');
select is(pg_temp.body(:ana, 'dropoff'), '2 days until you drop off the leaderboard. Check in to stay on it.',
  'the warning says how long is left');
select is(fff_private.warn_dropoff(), 0, 'once per quiet stretch');
update fff.game_settings set nudge_day_start = '23:59:58';
insert into fff.logs (user_id, kind, zone, distance_mi, season_id, logged_at)
  values (:ana, 'ping', 'scoring', 1, (select id from season), now() - interval '5 days 1 hour');
select is(fff_private.warn_dropoff(now()), 0, 'never at night');
update fff.game_settings set nudge_day_start = '00:00';

-- Sunday recap at 6 PM local: rank, points, who's just ahead. Cy is off the board (8 days quiet).
delete from fff.logs;
insert into fff.logs (user_id, kind, zone, distance_mi, season_id, logged_at) values
  (:ana, 'ping', 'scoring', 100, (select id from season), now()),
  (:ben, 'ping', 'scoring', 60,  (select id from season), now()),
  (:cy,  'ping', 'scoring', 300, (select id from season), now());
create temporary table noon as select (date_trunc('day', now() at time zone 'UTC') + interval '12 hours') at time zone 'UTC' as t;
update fff.game_settings set recap_local_dow = extract(dow from (select t from noon) at time zone 'UTC'),
  recap_local_time = '11:30';
select is(fff_private.send_recaps((select t from noon) - interval '1 hour'), 0, 'not before 6 PM local');
select is(fff_private.send_recaps((select t from noon)), 3, 'everyone on the board gets a recap');
select is(pg_temp.body(:ben, 'recap'), 'You''re #3 this season with 60 pts. Ana is 40 pts ahead of you.',
  'rank, points and who is just ahead');
select is(pg_temp.body(:cy, 'recap'), 'You''re #1 this season with 300 pts. Ana is 200 pts behind you.',
  'first place hears who is behind');
select is(fff_private.send_recaps((select t from noon) + interval '10 minutes'), 0, 'one recap a week');

-- Season countdown the mornings 4 weeks, 2 weeks and 1 week out. Ben went quiet 10 days ago, so he's off the board.
update fff.logs set logged_at = now() - interval '10 days' where user_id = :ben;
create temporary table ends as select ends_at, name from fff.seasons where id = (select id from season);
-- Noon UTC on the Pacific day that is N days before the end (players are on UTC, countdown from 10 AM).
create function pg_temp.out(days int) returns timestamptz language sql as $$
  select ((((select ends_at from ends) at time zone 'America/Los_Angeles') - make_interval(days => days))::date
          + time '12:00') at time zone 'UTC' $$;
select is(fff_private.season_countdown(pg_temp.out(9)), 0, 'nothing on other days');
select is(fff_private.season_countdown(pg_temp.out(28) - interval '3 hours'), 0, 'not before 10 AM local');
select is(fff_private.season_countdown(pg_temp.out(28)), 3, '4 weeks out, everyone who scored this season hears it');
select is((select title || ' / ' || body from fff.outbox where user_id = :ana and data ->> 'type' = 'season_end'),
  '🏁 4 weeks left in ' || (select name from ends)
    || ' / You''re #2. Every check-in still counts. Cy is 200 pts ahead of you.',
  'weeks left, rank and who to catch');
select is(pg_temp.body(:ben, 'season_end'), 'Check in to get back on the leaderboard before the season ends.',
  'off the board: a nudge to come back');
select is(fff_private.season_countdown(pg_temp.out(28) + interval '2 hours'), 0, 'once per countdown day');
-- Ana closes to 10.4 pts behind Cy: the push says what one check-in takes.
insert into fff.logs (user_id, kind, zone, distance_mi, season_id, logged_at)
  values (:ana, 'ping', 'scoring', 189.63, (select id from season), now());
select is(fff_private.season_countdown(pg_temp.out(14)), 3, '2 weeks out');
select is(pg_temp.body(:ana, 'season_end'),
  'You''re #2. Cy is 10.4 pts ahead of you. Check in more than 10.4 miles from a McDonald''s to pass them and move up to #1.',
  'close behind: the check-in that passes them');
select is(pg_temp.body(:cy, 'season_end'), 'You''re #1. Hold on to it. Ana is 11 pts behind you.', 'first place hears who is close');
select is(fff_private.season_countdown(pg_temp.out(7)), 3, '1 week out');
select is((select title from fff.outbox where user_id = :ana and data ->> 'type' = 'season_end' order by id desc limit 1),
  '🏁 1 week left in ' || (select name from ends), 'one week, singular');
select is(pg_temp.n(:ana, 'season_end'), 3::bigint, 'three countdowns in all');

select fff_private.run_minutely();
select * from finish();
rollback;
