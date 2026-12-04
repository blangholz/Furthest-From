-- 50 state spots: DC is retired and the monthly import skips it.
begin;
select plan(4);
select fff.t_admin();

-- An older import that still had DC.
insert into fff.extremes (kind, state, rank, geom, distance_mi, land, nearest)
  values ('state', 'DC', null, fff_private.point(38.84253, -76.99652), 1.9, 'Congress Heights', 'Oxon Hill, MD');
select fff_private.begin_import('test', 'dc');
insert into fff_private.stage_spots (kind, state, rank, lat, lon, distance_mi, land, nearest) values
  ('state', 'DC', null, 38.84253, -76.99652, 1.9, 'Congress Heights', 'Oxon Hill, MD'),
  ('state', 'NV', null, 37.92599, -116.31842, 119.8, 'Tonopah Field Office (BLM, OA)', 'Pahrump NV');
select is((select count(*) from fff_private.stage_spots where state = 'DC'), 0::bigint, 'the import skips DC');
select is((select count(*) from fff_private.stage_spots where state = 'NV'), 1::bigint, 'real states still load');
select fff_private.finish_import((select max(id) from fff.data_versions));
select is((select count(*) from fff.extremes where kind = 'state' and state = 'DC' and active), 0::bigint,
  'DC is no longer an active spot');
select fff.t_as('00000000-0000-0000-0000-00000000000a');
select is((select count(*) from fff.spots() where state = 'DC'), 0::bigint, 'and is not in the tick list');
select * from finish();
rollback;
