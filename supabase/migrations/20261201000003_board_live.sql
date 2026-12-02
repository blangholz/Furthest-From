-- Live leaderboard: whenever a check-in lands (or logs are removed, as when an account is
-- deleted), broadcast "changed" on the public Realtime channel "fff-board". Open apps
-- reload the board when they hear it, so a new player shows up without a restart.
--
-- The message carries no data (an empty payload): clients still read the board through
-- fff.leaderboard() with their own auth, so nothing leaks through the public channel.
-- A Realtime failure must never fail a check-in, hence the exception handler.

create or replace function fff_private.board_changed() returns trigger
language plpgsql security definer set search_path = fff, public as $$
begin
  begin
    perform realtime.send('{}'::jsonb, 'changed', 'fff-board', false);
  exception when others then
    raise warning 'board_changed broadcast failed: %', sqlerrm;
  end;
  return null;
end $$;

revoke all on function fff_private.board_changed() from public;

drop trigger if exists board_changed on fff.logs;
create trigger board_changed after insert or delete on fff.logs
  for each statement execute function fff_private.board_changed();
