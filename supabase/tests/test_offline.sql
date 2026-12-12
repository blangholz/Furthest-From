-- Offline check-ins: saved on the phone with the time they were made, sent when service returns.
begin;
select plan(14);

\set cy '''00000000-0000-0000-0000-00000000000c'''

select fff.t_admin();
-- A 1:20 PM window three days ago that Cy had no service for (the server marked it missed).
insert into fff.ping_deliveries (user_id, local_date, time_zone, opens_at, closes_at, status)
  values (:cy, (now() at time zone 'America/Los_Angeles')::date - 3, 'America/Los_Angeles',
          now() - interval '3 days', now() - interval '3 days' + interval '1 hour', 'missed');

select fff.t_as(:cy);
create temporary table r1 as select fff.submit_log(39.4935, -117.0669, 'ping', now() - interval '3 days' + interval '10 minutes',
  null, '11111111-1111-1111-1111-111111111111') as r;
select is((select r ->> 'zone' from r1), 'scoring', 'a check-in made offline three days ago scores');
select ok((select (r ->> 'late')::boolean from r1), 'it is marked late');
select fff.t_admin();
select is((select logged_at from fff.logs where user_id = :cy), now() - interval '3 days' + interval '10 minutes', 'logged for when it was made');
select is((select uploaded_at from fff.logs where user_id = :cy), now(), 'uploaded_at is when it arrived');
select is((select status from fff.ping_deliveries where user_id = :cy), 'logged', 'the missed window is now logged');

-- The answer was lost and the phone sends it again.
select fff.t_as(:cy);
create temporary table r2 as select fff.submit_log(39.4935, -117.0669, 'ping', now() - interval '3 days' + interval '10 minutes',
  null, '11111111-1111-1111-1111-111111111111') as r;
select is((select r ->> 'log_id' from r2), (select r ->> 'log_id' from r1), 'a repeat returns the first check-in');
select ok((select (r ->> 'repeat')::boolean from r2), 'and says it was a repeat');
select fff.t_admin();
select is((select count(*)::int from fff.logs where user_id = :cy), 1, 'still one log');

-- Past the grace (7 days): refused.
select fff.t_as(:cy);
select throws_ok($$ select fff.submit_log(39.4935, -117.0669, 'ping', now() - interval '8 days') $$,
  'P0001', 'too_late', 'eight days late is too late');

-- Offline in another time zone: 1:30 PM in New York is 10:30 AM in Los Angeles (the server's
-- time zone for Cy). The phone's time zone lets it match that day's ping.
select fff.t_admin();
insert into fff.ping_deliveries (user_id, local_date, time_zone, opens_at, closes_at, status)
  values (:cy, (now() at time zone 'America/Los_Angeles')::date - 2, 'America/Los_Angeles',
          (((now() at time zone 'America/Los_Angeles')::date - 2) + time '13:20') at time zone 'America/Los_Angeles',
          (((now() at time zone 'America/Los_Angeles')::date - 2) + time '14:20') at time zone 'America/Los_Angeles', 'missed');
update fff.game_settings set ping_local_time = '13:20';
select fff.t_as(:cy);
select throws_ok(format($$ select fff.submit_log(39.4935, -117.0669, 'ping', %L) $$,
    (((now() at time zone 'America/New_York')::date - 2) + time '13:30') at time zone 'America/New_York'),
  'P0001', 'no_open_ping', 'without the phone''s time zone it misses');
select is((fff.submit_log(39.4935, -117.0669, 'ping',
    (((now() at time zone 'America/New_York')::date - 2) + time '13:30') at time zone 'America/New_York',
    null, null, 'America/New_York') ->> 'zone'), 'scoring', 'with it, it counts');

-- Extra Fries sent twice are spent once.
select fff.t_admin();
insert into fff.extra_fries (user_id, earned_at, expires_at) values (:cy, now() - interval '2 days', now() + interval '7 days');
select fff.t_as(:cy);
select fff.submit_log(39.4935, -117.0669, 'extra_fries', now() - interval '1 day', null, '22222222-2222-2222-2222-222222222222');
select fff.submit_log(39.4935, -117.0669, 'extra_fries', now() - interval '1 day', null, '22222222-2222-2222-2222-222222222222');
select fff.t_admin();
select is((select count(*)::int from fff.extra_fries where user_id = :cy and used_at is not null), 1, 'one Extra Fries spent');

-- A spot ticked with no service, sent the next day.
select id as spot from fff.extremes where kind = 'top100' and rank = 2 \gset
select fff.t_as(:cy);
select is((fff.submit_log(41.91009, -119.55926, 'extreme', now() - interval '1 day',
  :spot, '33333333-3333-3333-3333-333333333333') ->> 'kind'),
  'extreme', 'an offline tick counts');
select fff.t_admin();
select is((select count(*)::int from fff.extreme_ticks where user_id = :cy), 1, 'the spot is ticked');

select * from finish();
rollback;
