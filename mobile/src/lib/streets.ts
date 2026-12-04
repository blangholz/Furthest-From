// Thin street lines under the Vicinity map (a trial). Roads come from OpenStreetMap as vector
// tiles (OpenFreeMap, free, no key), fetched on the phone. Tiles are already simplified for
// their zoom, so a zoomed-out view gets highways and main roads and a close one gets every
// street. Only whole tiles (a few miles square when close) are requested, never your spot.
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import type { LatLon } from './geo';
import type { Pt } from './minimap';

export type RoadClass = 'major' | 'minor';
export type Road = { cls: RoadClass; pts: LatLon[] };

const MAX_Z = 14; // OpenFreeMap's deepest zoom
const MIN_Z = 4; // highways start here
const TILE_PX = 320; // aim for tiles about this wide on screen
const MAX_TILES = 16;
const MAJOR = new Set(['motorway', 'trunk']);
// Thinner roads join as you zoom in, so a wide view doesn't turn into a grey mesh.
// (Tile zoom 13 is about 3 mi across on a phone; 11 about 12 mi.) Primary roads draw bold
// once you're zoomed in past 12 mi, and thin before that.
const MINOR_FROM_Z: Record<string, number> = { primary: 4, secondary: 9, tertiary: 11, minor: 13 };
export const roadClass = (cls: string, z: number): RoadClass | null =>
  MAJOR.has(cls) || (cls === 'primary' && z >= 11) ? 'major' : z >= (MINOR_FROM_Z[cls] ?? Infinity) ? 'minor' : null;

/** Tile zoom for a view `spanMi` across and `w` px wide at latitude `lat`. */
export function tileZoom(spanMi: number, w: number, lat: number): number {
  const pxPerMi = w / spanMi;
  const worldMi = 69 * 360 * Math.cos((lat * Math.PI) / 180);
  const z = Math.floor(Math.log2((worldMi * pxPerMi) / TILE_PX));
  return Math.max(MIN_Z, Math.min(MAX_Z, z));
}

const tileX = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z);
const tileY = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

/** Tiles covering `radiusMi` around `pos` at zoom z, nearest first, capped. */
export function tilesAround(pos: LatLon, radiusMi: number, z: number): { z: number; x: number; y: number }[] {
  const dLat = radiusMi / 69;
  const dLon = radiusMi / (69 * Math.cos((pos.lat * Math.PI) / 180));
  const x0 = tileX(pos.lon - dLon, z), x1 = tileX(pos.lon + dLon, z);
  const y0 = tileY(pos.lat + dLat, z), y1 = tileY(pos.lat - dLat, z);
  const cx = tileX(pos.lon, z), cy = tileY(pos.lat, z);
  const out = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ z, x, y });
  out.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
  return out.slice(0, MAX_TILES);
}

/** Tile-local point (0..extent) to lat/lon. */
function unproject(z: number, x: number, y: number, px: number, py: number, extent: number): LatLon {
  const n = 2 ** z;
  const lon = ((x + px / extent) / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / extent)) / n))) * 180) / Math.PI;
  return { lat, lon };
}

/** Road lines out of one decoded tile's `transportation` layer. */
export function roadsFromTile(buf: ArrayBuffer | Uint8Array, t: { z: number; x: number; y: number }): Road[] {
  const layer = new VectorTile(new Pbf(buf)).layers.transportation;
  if (!layer) return [];
  const out: Road[] = [];
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    const cls = roadClass(String(f.properties.class ?? ''), t.z);
    if (!cls || f.type !== 2) continue;
    for (const line of f.loadGeometry()) {
      if (line.length < 2) continue;
      out.push({ cls, pts: line.map((p) => unproject(t.z, t.x, t.y, p.x, p.y, f.extent)) });
    }
  }
  return out;
}

/** SVG path data for each class, projected and shifted by `pad` so it lands in the padded layer. */
export function roadPaths(roads: Road[], project: (p: LatLon) => Pt, pad: number): Record<RoadClass, string> {
  const d: Record<RoadClass, string[]> = { major: [], minor: [] };
  for (const road of roads) {
    let seg = '';
    road.pts.forEach((p, i) => {
      const q = project(p);
      seg += `${i ? 'L' : 'M'}${(q.x + pad).toFixed(1)} ${(q.y + pad).toFixed(1)}`;
    });
    d[road.cls].push(seg);
  }
  return { major: d.major.join(''), minor: d.minor.join('') };
}

// The tile URL carries a build date that changes, so read it from the TileJSON once per run.
const TILEJSON = 'https://tiles.openfreemap.org/planet';
let template: Promise<string> | null = null;
const tileUrl = () => {
  template ??= fetch(TILEJSON).then((r) => r.json()).then((j: { tiles: string[] }) => j.tiles[0]).catch((e) => {
    template = null;
    throw e;
  });
  return template;
};

const cache = new Map<string, Promise<Road[]>>();
function loadTile(t: { z: number; x: number; y: number }): Promise<Road[]> {
  const key = `${t.z}/${t.x}/${t.y}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = tileUrl()
      .then((u) => fetch(u.replace('{z}', String(t.z)).replace('{x}', String(t.x)).replace('{y}', String(t.y))))
      .then((r) => {
        if (!r.ok) throw new Error(`tile ${r.status}`);
        return r.arrayBuffer();
      })
      .then((buf) => roadsFromTile(new Uint8Array(buf), t))
      .catch(() => {
        cache.delete(key); // retry on a later view
        return [];
      });
    if (cache.size > 200) cache.clear();
    cache.set(key, hit);
  }
  return hit;
}

/** Roads for a view `spanMi` across and `w` px wide, out to `radiusMi` (the turned map's corners).
 *  `key` changes only when the set of tiles does. */
export function fetchRoads(pos: LatLon, spanMi: number, w: number, radiusMi: number): { key: string; roads: Promise<Road[]> } {
  const tiles = tilesAround(pos, radiusMi, tileZoom(spanMi, w, pos.lat));
  return {
    key: tiles.map((t) => `${t.z}/${t.x}/${t.y}`).join(','),
    roads: Promise.all(tiles.map(loadTile)).then((all) => all.flat()),
  };
}
