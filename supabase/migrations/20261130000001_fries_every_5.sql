-- Extra Fries every 5 qualifying check-ins instead of 7 (Decision #45, supersedes the 7 in #7).
-- Players already holding 5 or 6 credits earn on their next qualifying check-in
-- (submit_log loops while credits >= fries_per_credits).
alter table fff.game_settings alter column fries_per_credits set default 5;
update fff.game_settings set fries_per_credits = 5;

-- DEV: testers can grant themselves one Extra Fries to see the "use it" flow on Home.
create or replace function fff.dev_grant_extra_fries()
returns void language plpgsql security definer set search_path = fff, extensions, public as $$
declare me fff.profiles; s fff.game_settings;
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select * into me from fff.profiles where id = auth.uid();
  if not coalesce(me.is_tester, false) then raise exception 'not_tester' using errcode = '42501'; end if;
  s := fff_private.settings();
  insert into fff.extra_fries (user_id, earned_at, expires_at) values (me.id, now(), now() + s.fries_ttl);
end $$;

revoke all on function fff.dev_grant_extra_fries() from public, anon;
grant execute on function fff.dev_grant_extra_fries() to authenticated;
