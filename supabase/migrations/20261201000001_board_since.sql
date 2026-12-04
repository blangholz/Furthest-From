-- Fresh leaderboard for 0.2.0 (phone sign-in), without deleting anything.
--
-- game_settings.board_since: when set, the leaderboard counts only check-ins logged at or
-- after it, and players with none since then drop off the global board. Null (the
-- default) means everything counts, so applying this file changes nothing until the
-- day 0.2.0 goes out, when you run:
--
--   update fff.game_settings set board_since = now();
--
-- Old logs stay in fff.logs and players' own totals (my_status) are unchanged. Set it
-- back to null to show the old board again.

alter table fff.game_settings add column if not exists board_since timestamptz;

create or replace function fff.leaderboard(p_scope text default 'friends', p_period text default 'season',
                                              p_limit int default 100)
returns table (rank bigint, user_id uuid, display_name text, points numeric, logs bigint, is_me boolean)
language sql stable security definer set search_path = fff, extensions, public as $$
  with season as (select (fff_private.season_for(now())).id as id),
  players as (
    select p.id from fff.profiles p
    where case p_scope
      when 'friends' then p.id = auth.uid() or p.id in (select fff_private.friend_ids(auth.uid()))
      when 'global' then (select count(*) from fff_private.friend_ids(p.id))
                         >= (select global_min_friends from fff.game_settings limit 1)
      else false end
  ),
  totals as (
    select pl.id, coalesce(sum(l.points), 0) as points, count(l.id) filter (where l.zone = 'scoring') as logs
    from players pl
    left join fff.logs l on l.user_id = pl.id and l.zone = 'scoring'
      and (p_period = 'all' or l.season_id = (select id from season))
      and l.logged_at >= coalesce((select board_since from fff.game_settings limit 1), '-infinity'::timestamptz)
    group by pl.id
    having p_scope <> 'global' or count(l.id) > 0 or pl.id = auth.uid()
  ),
  ranked as (
    select rank() over (order by t.points desc) as rank, t.id, fff_private.player_name(t.id) as name,
           t.points, t.logs, t.id = auth.uid() as is_me
    from totals t
  )
  select * from ranked where ranked.rank <= p_limit or ranked.is_me order by ranked.rank, ranked.name
$$;
