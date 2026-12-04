-- Passed on the leaderboard (Benjamin, Dec 4): the moment a check-in moves someone up the
-- season board, everyone they just passed gets a push: "Sam just passed you on the leaderboard."
--
-- - Runs after each scoring check-in lands (a trigger on fff.logs), so it covers the daily
--   ping, Extra Fries and spot ticks alike, and an offline check-in when it uploads.
-- - "Passed" uses the same season points as the board (scoring check-ins this season, since
--   board_since): you had at least as many points as them before this check-in and fewer after.
-- - Same players as the global board (global_min_friends, 0 today). Players off the board for
--   a quiet week still hear it: it's a nudge to come back.
-- - A late (offline) upload says "passed you", not "just passed you".
-- - Home and Passport check-ins score nothing, so they pass nobody. A check-in for an earlier
--   season (a late upload across the season line) passes nobody either.
-- - A failure here never fails the check-in.

create or replace function fff_private.notify_passed() returns trigger
language plpgsql security definer set search_path = fff, extensions, public as $$
declare
  s fff.game_settings;
  cur bigint;
  since timestamptz;
  pts_after numeric;
  pts_before numeric;
  late boolean;
  who text;
begin
  begin
    s := fff_private.settings();
    cur := (fff_private.season_for(now())).id;
    since := coalesce(s.board_since, '-infinity'::timestamptz);
    if new.season_id is distinct from cur or new.logged_at < since then return null; end if;
    if (select count(*) from fff_private.friend_ids(new.user_id)) < s.global_min_friends then return null; end if;

    select coalesce(sum(l.points), 0) into pts_after from fff.logs l
      where l.user_id = new.user_id and l.zone = 'scoring' and l.season_id = cur and l.logged_at >= since;
    pts_before := pts_after - new.points;
    late := new.logged_at < new.uploaded_at - interval '10 minutes';
    who := fff_private.player_name(new.user_id);

    insert into fff.outbox (user_id, title, body, data)
    select t.user_id, '🍟 McFarthest',
           who || case when late then ' passed you' else ' just passed you' end || ' on the leaderboard.',
           jsonb_build_object('type', 'passed', 'log_id', new.id)
    from (select l.user_id, sum(l.points) as pts from fff.logs l
          where l.zone = 'scoring' and l.season_id = cur and l.logged_at >= since and l.user_id <> new.user_id
          group by l.user_id) t
    where t.pts >= pts_before and t.pts < pts_after
      and (select count(*) from fff_private.friend_ids(t.user_id)) >= s.global_min_friends;
  exception when others then
    raise warning 'notify_passed failed: %', sqlerrm;
  end;
  return null;
end $$;

revoke all on function fff_private.notify_passed() from public;

drop trigger if exists notify_passed on fff.logs;
create trigger notify_passed after insert on fff.logs
  for each row when (new.zone = 'scoring' and new.points > 0)
  execute function fff_private.notify_passed();
