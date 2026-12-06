-- Furthest check-in of the day (Benjamin, Dec 6). Two pushes once the day's check-in window has
-- closed for every player:
--
-- 1. Every day, whoever had the day's furthest daily check-in gets a congrats, e.g.
--    "Congrats! Of everyone on the leaderboard you got furthest from a McDonald's today!"
-- 2. Every once in a while (Wednesdays and Saturdays by default), everyone else on the
--    leaderboard hears who it was and how far: "Ana got furthest from a McDonald's today: 87 miles."
--
-- - "The day" is the daily check-in (the 1:20 PM ping), by each player's own local date. Extra
--   Fries and spot ticks don't count. Test pings don't count.
-- - Only players on the leaderboard: on the board, enough friends for the global board, and
--   checked in after board_since. A tie congratulates everyone tied.
-- - It goes out when the window has closed in every player's time zone (about 4:20 PM Pacific
--   for players in Hawaii), and only within 12 hours of that, so turning it on never sends a
--   backlog. The group push skips anyone whose local time is outside nudge_day_start..end.
-- - Six versions of each, rotating by date, so it doesn't get stale.
-- - Set day_best_congrats to false, or day_best_all_dows to null, to turn either one off.

alter table fff.game_settings
  add column if not exists day_best_congrats boolean default true,
  add column if not exists day_best_all_dows int[] default '{3,6}';   -- 0 = Sunday

create table if not exists fff_private.day_best_sent (
  local_date date primary key,
  winner uuid references fff.profiles (id) on delete set null,
  miles numeric,
  sent_at timestamptz not null default now()
);
alter table fff_private.day_best_sent enable row level security;  -- no policies: only the job reads it
revoke all on fff_private.day_best_sent from public, anon, authenticated;
-- Days that ended before this went live count as done, so turning it on sends nothing for them.
insert into fff_private.day_best_sent (local_date)
select generate_series((now() at time zone 'America/Los_Angeles')::date - 3,
                       (now() at time zone 'America/Los_Angeles')::date, '1 day')::date
on conflict do nothing;

-- The day's leaderboard check-ins for one local date.
create or replace function fff_private.day_best_candidates(p_date date)
returns table (user_id uuid, miles numeric, logged_at timestamptz)
language sql stable security definer set search_path = fff, extensions, public as $$
  with s as (select * from fff.game_settings limit 1)
  select l.user_id, l.distance_mi, l.logged_at
  from fff.logs l join fff.ping_deliveries pd on pd.id = l.delivery_id, s
  where pd.local_date = p_date and not pd.is_test and l.kind = 'ping' and l.zone = 'scoring'
    and l.logged_at >= coalesce(s.board_since, '-infinity'::timestamptz)
    and fff_private.on_board(l.user_id)
    and (select count(*) from fff_private.friend_ids(l.user_id)) >= s.global_min_friends
$$;

create or replace function fff_private.announce_day_best(p_now timestamptz default now()) returns int
language plpgsql set search_path = fff, extensions, public as $$
declare
  s fff.game_settings := fff_private.settings();
  d date;
  closed_at timestamptz;
  top numeric;
  first_winner uuid;
  mi text;
  v int;
  n int := 0;
  k int;
  congrats text[] := array[
    'Congrats! Of everyone on the leaderboard you got furthest from a McDonald''s today!',
    'Your {mi}-mile check-in was the furthest from a McDonald''s today. Nobody on the leaderboard beat it.',
    'You won the day! {mi} miles from the nearest McDonald''s, further than anyone else on the leaderboard.',
    'Today''s furthest check-in was yours: {mi} miles from a McDonald''s. Nice.',
    '{mi} miles from a McDonald''s. That''s the furthest anyone on the leaderboard got today, and it was you.',
    'Top of the board today! Nobody checked in further from a McDonald''s than your {mi} miles.'];
  everyone text[] := array[
    '{name} got furthest from a McDonald''s today: {mi} miles.',
    'Today''s furthest check-in: {name}, {mi} miles from the nearest McDonald''s.',
    '{name} checked in {mi} miles from a McDonald''s today. Nobody got further.',
    '{mi} miles. That''s how far from a McDonald''s {name} got today.',
    '{name} won the day at {mi} miles from a McDonald''s. Can you beat it tomorrow?',
    'Furthest from the fries today: {name}, {mi} miles out.'];
begin
  for d in select generate_series((p_now at time zone 'UTC')::date - 2, (p_now at time zone 'UTC')::date, '1 day')::date
  loop
    continue when exists (select 1 from fff_private.day_best_sent b where b.local_date = d);
    -- When the window closed for the last time zone that has this date.
    select max(((d + s.ping_local_time) at time zone tz) + s.ping_window) into closed_at
    from (select distinct p.time_zone as tz from fff.profiles p where p.onboarded_at is not null) z;
    continue when closed_at is null or closed_at > p_now or closed_at <= p_now - interval '12 hours';
    continue when exists (select 1 from fff.ping_deliveries pd
                          where pd.local_date = d and pd.status = 'open' and not pd.is_test);

    select max(c.miles) into top from fff_private.day_best_candidates(d) c;
    select c.user_id into first_winner from fff_private.day_best_candidates(d) c where c.miles = top order by c.logged_at limit 1;
    insert into fff_private.day_best_sent (local_date, winner, miles) values (d, first_winner, top);
    continue when top is null;

    mi := to_char(round(top), 'FM999,999');
    v := ((d - date '2026-01-04') % 6) + 1;

    if coalesce(s.day_best_congrats, false) then
      insert into fff.outbox (user_id, title, body, data)
      select distinct c.user_id, '🏆 Furthest today!', replace(congrats[v], '{mi}', mi),
             jsonb_build_object('type', 'day_best', 'local_date', d)
      from fff_private.day_best_candidates(d) c where c.miles = top;
      get diagnostics k = row_count; n := n + k;
    end if;

    if s.day_best_all_dows is not null and extract(dow from d)::int = any (s.day_best_all_dows) then
      insert into fff.outbox (user_id, title, body, data)
      select r.user_id, '🍟 Furthest today',
             replace(replace(everyone[v], '{name}', fff_private.player_name(first_winner)), '{mi}', mi),
             jsonb_build_object('type', 'day_best_all', 'local_date', d)
      from fff_private.board_ranks() r join fff.profiles p on p.id = r.user_id
      where r.user_id not in (select c.user_id from fff_private.day_best_candidates(d) c where c.miles = top)
        and (p_now at time zone p.time_zone)::time between s.nudge_day_start and s.nudge_day_end;
      get diagnostics k = row_count; n := n + k;
    end if;
  end loop;
  return n;
end $$;

-- Same as 20261204000002_nudges.sql, plus the furthest-of-the-day pushes.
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
  begin perform fff_private.announce_day_best();
  exception when others then raise warning 'announce_day_best failed: %', sqlerrm; end;
end $$;

revoke all on function fff_private.announce_day_best(timestamptz), fff_private.day_best_candidates(date)
  from public, anon, authenticated;
