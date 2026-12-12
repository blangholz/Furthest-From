-- Furthest check-in of the day: a congrats to the winner, and some days a push to everyone else.
begin;
select plan(11);

\set ana '''00000000-0000-0000-0000-00000000000a'''
\set ben '''00000000-0000-0000-0000-00000000000b'''
\set cy  '''00000000-0000-0000-0000-00000000000c'''

select fff.t_admin();
delete from fff.outbox;
delete from fff.logs;
delete from fff.ping_deliveries;
delete from fff_private.day_best_sent;
update fff.game_settings set global_min_friends = 0, board_since = null, board_inactive_days = null,
  nudge_day_start = '00:00', nudge_day_end = '23:59:59', day_best_congrats = true;
update fff.profiles set time_zone = 'UTC', onboarded_at = coalesce(onboarded_at, now());
create temporary table season as select (fff_private.season_for(now())).id as id;
create temporary table day as select (now() at time zone 'UTC')::date - 1 as d;
update fff.game_settings set day_best_all_dows = array[extract(dow from (select d from day))::int];
create function pg_temp.at(t time) returns timestamptz language sql as
  $$ select ((select d from day) + t) at time zone 'UTC' $$;
create function pg_temp.check_in(u uuid, mi numeric, test boolean default false) returns void language sql as $$
  with dl as (
    insert into fff.ping_deliveries (user_id, local_date, time_zone, opens_at, closes_at, status, is_test)
    values (u, (select d from day), 'UTC', pg_temp.at('13:20'), pg_temp.at('14:20'), 'logged', test)
    returning id)
  insert into fff.logs (user_id, kind, zone, distance_mi, season_id, delivery_id, logged_at)
  select u, 'ping', 'scoring', mi, (select id from season), dl.id, pg_temp.at('13:30') from dl
$$;
create function pg_temp.body(u uuid, t text) returns text language sql as
  $$ select body from fff.outbox where user_id = u and data ->> 'type' = t order by id desc limit 1 $$;

select pg_temp.check_in(:ana, 120.4);
select pg_temp.check_in(:ben, 80);
select pg_temp.check_in(:cy, 60);
delete from fff.outbox;

select is(fff_private.announce_day_best(pg_temp.at('14:00')), 0, 'nothing while the window is still open');
select is(fff_private.announce_day_best(pg_temp.at('15:00')), 3, 'the winner and the two others hear it');
select is((select title from fff.outbox where user_id = :ana and data ->> 'type' = 'day_best'),
  '🏆 Furthest today!', 'the winner gets the congrats');
select matches(pg_temp.body(:ana, 'day_best'), '(Congrats! Of everyone|120)', 'in one of the versions, with the miles');
select is(pg_temp.body(:ana, 'day_best_all'), null, 'the winner gets no second push');
select matches(pg_temp.body(:ben, 'day_best_all'), 'Ana.*120|120.*Ana', 'everyone else hears who and how far');
select is(pg_temp.body(:cy, 'day_best_all'), pg_temp.body(:ben, 'day_best_all'), 'all the same version that day');
select is(fff_private.announce_day_best(pg_temp.at('15:05')), 0, 'once per day');
select is(fff_private.announce_day_best(pg_temp.at('15:00') + interval '13 hours'), 0, 'no backlog after 12 hours');

-- An off day: only the congrats. A test ping never wins.
delete from fff.outbox;
delete from fff_private.day_best_sent;
update fff.game_settings set day_best_all_dows = array[(extract(dow from (select d from day))::int + 1) % 7];
select pg_temp.check_in(:cy, 500, true);
select is(fff_private.announce_day_best(pg_temp.at('15:00')), 1, 'off day: just the congrats');
select is((select user_id from fff.outbox where data ->> 'type' = 'day_best'), :ana::uuid, 'and a 500-mile test ping does not win');

select * from finish();
rollback;
