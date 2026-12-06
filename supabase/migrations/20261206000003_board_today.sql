-- Today's check-in under each name on the leaderboard (Benjamin, bug report #95, Dec 6):
-- "Just now · +3.2", "3 hours ago · +3.2", "2 hours ago · Home".
--
-- - Each player's latest check-in of any kind (daily, Extra Fries, spot tick) whose date in
--   that player's own time zone is today. Home-zone check-ins are listed too (0 points).
-- - Only when, zone and points go out. No distance, no place.
-- - Adds three columns, so the function is dropped and re-created (return type change).

begin;

drop function if exists fff.leaderboard(text, text, int);

-- Same as 20261202000001_board_inactive.sql, plus today_at / today_points / today_zone.
create function fff.leaderboard(p_scope text default 'friends', p_period text default 'season',
                                p_limit int default 100)
returns table (rank bigint, user_id uuid, display_name text, points numeric, logs bigint, is_me boolean,
               today_at timestamptz, today_points numeric, today_zone text)
language sql stable security definer set search_path = fff, extensions, public as $$
  with season as (select (fff_private.season_for(now())).id as id),
  players as (
    select p.id from fff.profiles p
    where case p_scope
      when 'friends' then p.id = auth.uid() or p.id in (select fff_private.friend_ids(auth.uid()))
      when 'global' then (select count(*) from fff_private.friend_ids(p.id))
                         >= (select global_min_friends from fff.game_settings limit 1)
      else false end
      and (p.id = auth.uid() or fff_private.on_board(p.id))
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
  select r.rank, r.id, r.name, r.points, r.logs, r.is_me, td.logged_at, td.points, td.zone
  from ranked r
  left join lateral (
    select l.logged_at, l.points, l.zone
    from fff.logs l join fff.profiles p on p.id = l.user_id
    where l.user_id = r.id
      and l.logged_at > now() - interval '26 hours'
      and (l.logged_at at time zone p.time_zone)::date = (now() at time zone p.time_zone)::date
    order by l.logged_at desc limit 1
  ) td on true
  where r.rank <= p_limit or r.is_me
  order by r.rank, r.name
$$;

revoke all on function fff.leaderboard(text, text, int) from public, anon;
grant execute on function fff.leaderboard(text, text, int) to authenticated;

commit;
