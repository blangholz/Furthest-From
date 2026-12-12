-- The first check-in (Decisions #47, #48, #50): a one-minute extra window, apart from 1:20 PM.
begin;
select plan(12);

\set cy '''00000000-0000-0000-0000-00000000000c'''
\set dd '''00000000-0000-0000-0000-00000000000d'''

-- Cy takes it at home; Dee lets it run out.
insert into auth.users (id, email, raw_user_meta_data) values (:dd, 'dee@example.com', '{"full_name":"Dee"}');
select fff.t_as(:dd);
select fff.ensure_profile();
select fff.t_admin();
-- now() is fixed inside the test transaction, so onboarding is backdated to keep windows after it.
update fff.profiles set onboarded_at = now() - interval '10 minutes', time_zone = 'America/Los_Angeles' where id in (:cy, :dd);

select fff.t_as(:cy);
select lives_ok($$ select fff.set_home(39.4935, -117.0669) $$, 'Cy sets home');
select ok((fff.my_status()->>'first_check_in_due')::boolean, 'due once onboarded');
select lives_ok($$ select fff.open_first_check_in() $$, 'first check-in opens');
select fff.t_admin();
select is((select closes_at - opens_at from fff.ping_deliveries where user_id = :cy and first_check_in = 'real'),
  interval '1 minute', 'its window is one minute');
select fff.t_as(:cy);
select ok((fff.my_status()->>'first_check_in_due')::boolean, 'still due while its minute runs');
select is((fff.submit_log(39.4935, -117.0669, 'ping')->>'zone'), 'scoring', 'scores even at home (#48)');
select is((fff.my_status()->>'streak')::int, 1, 'counts toward the streak');
select is((fff.my_status()->>'today_logged')::boolean, false, 'today''s 1:20 PM check-in is still ahead');
select fff.t_admin();
insert into fff.ping_deliveries (user_id, local_date, time_zone, opens_at, closes_at)
  values (:cy, (now() at time zone 'America/Los_Angeles')::date, 'America/Los_Angeles', now(), now() + interval '1 hour')
  on conflict (user_id, local_date) where not is_test do nothing;
select is((select count(*)::int from fff.ping_deliveries where user_id = :cy and not is_test), 1, 'the 1:20 PM window still opens the same day');

select fff.t_as(:dd);
select fff.open_first_check_in();
select fff.t_admin();
update fff.ping_deliveries set opens_at = now() - interval '2 minutes', closes_at = now() - interval '1 minute'
  where user_id = :dd and first_check_in is not null;
select fff_private.close_ping_windows();
select fff.t_as(:dd);
select is((fff.my_status()->>'first_check_in_due')::boolean, false, 'once the minute is up it''s gone');
select is((fff.my_status()->>'streak')::int, 0, 'missing it breaks nothing');
select throws_ok($$ select fff.open_first_check_in() $$, 'P0001', 'no_first_check_in', 'it never reopens');
select fff.t_admin();

select * from finish();
rollback;
