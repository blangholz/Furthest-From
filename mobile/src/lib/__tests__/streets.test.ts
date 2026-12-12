import { roadClass, roadPaths, tileZoom, tilesAround } from '../streets';

describe('streets', () => {
  it('picks a deeper tile zoom as the view narrows, within 4..14', () => {
    expect(tileZoom(1, 360, 40)).toBe(14);
    expect(tileZoom(5, 360, 40)).toBe(12);
    expect(tileZoom(50, 360, 40)).toBe(8);
    expect(tileZoom(300, 360, 40)).toBe(6);
    expect(tileZoom(100000, 360, 40)).toBe(4);
  });

  it('covers the radius with a capped set of tiles, nearest first', () => {
    const pos = { lat: 39.74, lon: -104.99 };
    const tiles = tilesAround(pos, 3, 12);
    expect(tiles.length).toBeGreaterThanOrEqual(4);
    expect(tiles.length).toBeLessThanOrEqual(16);
    expect(tiles[0]).toEqual({ z: 12, x: 853, y: 1554 });
    expect(tilesAround(pos, 500, 12)).toHaveLength(16);
  });

  it('adds thinner roads only when zoomed in', () => {
    expect(roadClass('motorway', 5)).toBe('major');
    expect(roadClass('primary', 9)).toBe('minor');
    expect(roadClass('primary', 12)).toBe('major');
    expect(roadClass('minor', 12)).toBeNull();
    expect(roadClass('minor', 13)).toBe('minor');
    expect(roadClass('tertiary', 11)).toBe('minor');
    expect(roadClass('service', 14)).toBeNull();
  });

  it('builds path data per class', () => {
    const roads = [
      { cls: 'major' as const, pts: [{ lat: 0, lon: 0 }, { lat: 1, lon: 1 }] },
      { cls: 'minor' as const, pts: [{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }] },
    ];
    const d = roadPaths(roads, (p) => ({ x: p.lon * 10, y: p.lat * 10 }), 5);
    expect(d.major).toBe('M5.0 5.0L15.0 15.0');
    expect(d.minor).toBe('M5.0 5.0L15.0 5.0');
  });
});
