-- Passed on the leaderboard: everyone a check-in moves you past hears about it.
begin;
select plan(10);

\set ana '''00000000-0000-0000-0000-00000000000a'''
\set ben '''00000000-0000-0000-0000-00000000000b'''
\set cy  '''00000000-0000-0000-0000-00000000000c'''

select fff.t_admin();
delete from fff.outbox;
create temporary table season as select (fff_private.season_for(now())).id as id;
create function pg_temp.pushes(u uuid) returns bigint language sql as
  $$ select count(*) from fff.outbox where user_id = u and data ->> 'type' = 'passed' $$;

insert into fff.logs (user_id, kind, zone, distance_mi, season_id, logged_at)
  values (:ana, 'ping', 'scoring', 100, (select id from season), now());
insert into fff.logs (user_id, kind, zone, distance_mi, season_id, logged_at)
  values (:ben, 'ping', 'scoring', 60, (select id from season), now());
select is(pg_temp.pushes(:ana), 0::bigint, 'still behind Ana: nobody is passed');

insert into fff.logs (user_id, kind, zone, distance_mi, season_id, logged_at)
  values (:ben, 'ping', 'scoring', 50, (select id from season), now());
select is(pg_temp.pushes(:ana), 1::bigint, 'Ben goes from 60 to 110 and passes Ana (100)');
select is((select body from fff.outbox where user_id = :ana and data ->> 'type' = 'passed'),
  'Ben just passed you on the leaderboard by checking in 50 miles from a McDonald''s.', 'the push names who passed you and how far out they checked in');
select is(pg_temp.pushes(:ben), 0::bigint, 'the passer hears nothing');

-- An offline check-in uploaded two days later passes both of them.
insert into fff.logs (user_id, kind, zone, distance_mi, season_id, logged_at)
  values (:cy, 'ping', 'scoring', 300, (select id from season), now() - interval '2 days');
select is(pg_temp.pushes(:ana) + pg_temp.pushes(:ben), 3::bigint, 'Cy passes Ana and Ben at once');
select is((select count(*) from fff.outbox where user_id = :ben and body = 'Cy passed you on the leaderboard by checking in 300 miles from a McDonald''s.'),
  1::bigint, 'a late upload says passed, not just passed');

-- Distances round to whole miles, with a comma past a thousand.
insert into fff.logs (user_id, kind, zone, distance_mi, season_id, logged_at)
  values (:ana, 'ping', 'scoring', 1234.6, (select id from season), now());
select is((select body from fff.outbox where user_id = :cy and data ->> 'type' = 'passed'),
  'Ana just passed you on the leaderboard by checking in 1,235 miles from a McDonald''s.', 'rounded, with a comma');
delete from fff.logs where user_id = :ana and distance_mi = 1234.6;
delete from fff.outbox where user_id = :cy;

-- A home check-in scores nothing and passes nobody.
insert into fff.logs (user_id, kind, zone, distance_mi, season_id, logged_at)
  values (:ana, 'ping', 'home', 500, (select id from season), now());
select is(pg_temp.pushes(:cy), 0::bigint, 'home check-ins pass nobody');

-- Before a fresh start (board_since), points don't count, so nobody is passed.
update fff.game_settings set board_since = now() + interval '1 minute';
insert into fff.logs (user_id, kind, zone, distance_mi, season_id, logged_at)
  values (:ana, 'ping', 'scoring', 1000, (select id from season), now());
select is(pg_temp.pushes(:cy), 0::bigint, 'check-ins before board_since pass nobody');
update fff.game_settings set board_since = null;

-- The check-ins themselves all land as before.
select is((select count(*) from fff.logs where user_id = :ana and zone = 'scoring'), 2::bigint, 'check-ins land as before');

select * from finish();
rollback;
