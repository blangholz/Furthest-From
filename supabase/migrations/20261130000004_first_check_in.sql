-- First check-in right after onboarding (Decision #47). The first time a new player lands
-- on Home, whatever the time, the app opens a check-in for them on the spot. It is that
-- day's real daily check-in (counts toward the streak and Extra Fries like any other), so
-- the 1:20 PM window later that same day doesn't open again. From then on, check-ins only
-- happen at 1:20 PM or with Extra Fries.
--
-- "Due" = onboarded and no ping check-in logged since onboarding. Testers who reset their
-- onboarding (dev_reset_onboarding clears onboarded_at) get it again on the next run.
set search_path = fff, extensions, public;

create or replace function fff_private.first_check_in_due(p_user uuid) returns boolean
language sql stable set search_path = fff, extensions, public as $$
  select p.onboarded_at is not null
     and not exists (select 1 from fff.logs l
                     where l.user_id = p.id and l.kind = 'ping' and l.logged_at >= p.onboarded_at)
  from fff.profiles p where p.id = p_user
$$;

create or replace function fff.open_first_check_in()
returns jsonb
language plpgsql security definer set search_path = fff, extensions, public as $$
declare
  uid uuid := auth.uid();
  me fff.profiles;
  s fff.game_settings := fff_private.settings();
  today date;
  d fff.ping_deliveries;
begin
  if uid is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select * into me from fff.profiles where id = uid for update;
  if not coalesce(fff_private.first_check_in_due(uid), false) then
    raise exception 'no_first_check_in' using errcode = 'P0001';
  end if;
  today := (now() at time zone me.time_zone)::date;

  -- A window is already open (they landed during 1:20 PM, or called twice): use it.
  select * into d from fff.ping_deliveries
    where user_id = uid and status = 'open' and log_id is null and now() between opens_at and closes_at
    order by opens_at desc limit 1;

  if d.id is null then
    if exists (select 1 from fff.ping_deliveries where user_id = uid and local_date = today
               and not is_test and status = 'logged') then
      -- Only a tester re-running onboarding can get here (today's real check-in is done):
      -- open a test window so the flow still shows, without touching the real streak.
      insert into fff.ping_deliveries (user_id, local_date, time_zone, opens_at, closes_at, is_test)
      values (uid, today, me.time_zone, now(), now() + s.ping_window, true)
      returning * into d;
    else
      -- Today's real window: new, or reopened if today's 1:20 PM already came and went.
      insert into fff.ping_deliveries (user_id, local_date, time_zone, opens_at, closes_at)
      values (uid, today, me.time_zone, now(), now() + s.ping_window)
      on conflict (user_id, local_date) where not is_test
        do update set opens_at = excluded.opens_at, closes_at = excluded.closes_at, status = 'open'
      returning * into d;
      perform fff_private.recompute_streak(uid);
    end if;
  end if;

  return jsonb_build_object('id', d.id, 'opens_at', d.opens_at, 'closes_at', d.closes_at);
end $$;

revoke all on function fff.open_first_check_in() from public, anon;
grant execute on function fff.open_first_check_in() to authenticated;
revoke all on function fff_private.first_check_in_due(uuid) from public, anon, authenticated;

-- Same as 20261126000004_dev_reset_onboarding.sql, plus first_check_in_due.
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
                            and d.local_date = (now() at time zone me.time_zone)::date and d.status = 'logged'),
    'first_check_in_due', coalesce(fff_private.first_check_in_due(me.id), false),
    'extra_fries', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'earned_at', f.earned_at, 'expires_at', f.expires_at)
                                   order by f.expires_at)
                             from fff.extra_fries f
                             where f.user_id = me.id and f.used_at is null and f.expires_at > now()), '[]'::jsonb),
    'season', (select jsonb_build_object('id', x.id, 'name', x.name, 'ends_at', x.ends_at) from fff_private.season_for(now()) x),
    'season_points', coalesce((select sum(l.points) from fff.logs l
                               where l.user_id = me.id and l.season_id = (fff_private.season_for(now())).id), 0),
    'all_time_points', coalesce((select sum(l.points) from fff.logs l where l.user_id = me.id), 0)
  )
  from me, s
$$;
