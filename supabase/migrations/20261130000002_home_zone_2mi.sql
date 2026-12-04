-- Home zone shrinks from 5 miles to 2 (Decision #46, supersedes the 5 in #6).
-- Scores lock at log time (#9), so earlier home check-ins are not rescored.
alter table fff.game_settings alter column home_radius_m set default 3218.688; -- 2 miles
update fff.game_settings set home_radius_m = 3218.688;
