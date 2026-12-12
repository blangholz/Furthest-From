-- Passed push names how far out the passer checked in (Benjamin, Dec 6):
-- "Sam just passed you on the leaderboard by checking in 87 miles from a McDonald's."
-- The distance is the check-in that did the passing, rounded to whole miles. Everything else
-- is as in 20261204000001_passed_push.sql; the trigger already points at this function.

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
  miles bigint;
  how text;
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
    miles := round(new.distance_mi);
    how := case when miles = 1 then '1 mile' else to_char(miles, 'FM999,999') || ' miles' end;

    insert into fff.outbox (user_id, title, body, data)
    select t.user_id, '🍟 McFarthest',
           who || case when late then ' passed you' else ' just passed you' end
             || ' on the leaderboard by checking in ' || how || ' from a McDonald''s.',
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
