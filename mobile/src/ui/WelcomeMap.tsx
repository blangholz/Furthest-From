// A pretend vicinity map for the sign-in screen (bug report #30; first made for the old Welcome step, #7): the Home minimap's look
// (ruled grid, crosshair for you, dashed line to the nearest store) with fries standing in
// for McDonald's. Static, no location needed: it just shows what the game measures.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { dashes, gridLines } from '@/lib/minimap';
import { Crosshair } from './MiniMap';
import { colors, fonts, stroke } from './theme';

const HEIGHT = 170;
const GRID = 34;
// Stores as fractions of the box; the first is the nearest.
const FRIES = [
  { x: 0.74, y: 0.3 },
  { x: 0.9, y: 0.72 },
  { x: 0.16, y: 0.2 },
  { x: 0.24, y: 0.82 },
  { x: 0.95, y: 0.12 },
];
const ME = { x: 0.46, y: 0.6 };
const EMOJI = 20;

export function WelcomeMap() {
  const [w, setW] = useState(0);
  const h = HEIGHT - 2 * stroke;
  const me = { x: ME.x * w, y: ME.y * h };
  const near = { x: FRIES[0].x * w, y: FRIES[0].y * h };
  const mid = { x: (me.x + near.x) / 2, y: (me.y + near.y) / 2 };
  return (
    <View style={s.box} accessible accessibilityLabel="Map: you, the McDonald's around you, and a line to the nearest one"
      onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width) - 2 * stroke)}>
      {w > 0 ? (
        <>
          {gridLines(me.x, GRID, w).map((x) => <View key={`x${x}`} style={[s.vline, { left: x }]} />)}
          {gridLines(me.y, GRID, h).map((y) => <View key={`y${y}`} style={[s.hline, { top: y }]} />)}
          {dashes(me, near).map((d, i) => (
            <View key={`d${i}`} style={[s.dash, { left: d.x - d.len / 2, top: d.y - 0.5, width: d.len, transform: [{ rotate: `${d.deg}deg` }] }]} />
          ))}
          <Text style={[s.dist, { left: mid.x + 8, top: mid.y - 6 }]}>4.4 mi</Text>
          {FRIES.map((f, i) => (
            <Text key={i} style={[s.fries, { left: f.x * w - EMOJI / 2, top: f.y * h - EMOJI / 2 }]}>🍟</Text>
          ))}
          <Crosshair p={me} />
          <Text style={s.n}>N</Text>
        </>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  box: { height: HEIGHT, borderWidth: stroke, borderColor: colors.ink, overflow: 'hidden' },
  vline: { position: 'absolute', top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: colors.muted, opacity: 0.45 },
  hline: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: colors.muted, opacity: 0.45 },
  dash: { position: 'absolute', height: 1, backgroundColor: colors.ink },
  fries: { position: 'absolute', width: EMOJI + 4, fontSize: EMOJI, lineHeight: EMOJI + 4, textAlign: 'center' },
  dist: { ...fonts.alternate, position: 'absolute', fontSize: 11, letterSpacing: 1, color: colors.ink, backgroundColor: colors.bg, paddingHorizontal: 2 },
  n: { ...fonts.condensed, position: 'absolute', top: 4, left: 6, fontSize: 13, color: colors.ink },
});
