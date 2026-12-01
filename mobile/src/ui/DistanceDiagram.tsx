// A one-line diagram of what the game measures, for the Location onboarding step (bug report #22):
// the vicinity map's crosshair (you) on the left, its dashed line, and fries (the nearest
// McDonald's) on the right. No box, no grid: just the iconography, abstracted.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { dashes } from '@/lib/minimap';
import { Crosshair } from './MiniMap';
import { colors } from './theme';

const HEIGHT = 60;
const EMOJI = 36;
const SCALE = 1.6; // the map's crosshair, drawn bigger
const CROSS = 14; // MiniMap's crosshair half-width
const INSET = 40; // both ends sit in from the edges (bug report #25)

export function DistanceDiagram() {
  const [w, setW] = useState(0);
  const y = HEIGHT / 2;
  const me = { x: INSET, y };
  const fries = { x: w - INSET, y };
  return (
    <View style={s.wrap} accessible accessibilityLabel="Diagram: a line from you to the nearest McDonald's"
      onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))}>
      {w > 0 ? (
        <>
          {dashes({ x: me.x + CROSS * SCALE + 6, y }, { x: fries.x - EMOJI / 2 - 8, y }, 8, 6).map((d, i) => (
            <View key={i} style={[s.dash, { left: d.x - d.len / 2, top: d.y - 0.75, width: d.len, transform: [{ rotate: `${d.deg}deg` }] }]} />
          ))}
          <View style={[s.cross, { left: me.x - CROSS, top: y - CROSS }]}>
            <Crosshair p={{ x: CROSS, y: CROSS }} />
          </View>
          <Text style={[s.fries, { left: fries.x - (EMOJI + 6) / 2, top: y - (EMOJI + 6) / 2 }]}>🍟</Text>
        </>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { height: HEIGHT },
  dash: { position: 'absolute', height: 1.5, backgroundColor: colors.ink },
  cross: { position: 'absolute', width: CROSS * 2, height: CROSS * 2, transform: [{ scale: SCALE }] },
  fries: { position: 'absolute', width: EMOJI + 6, fontSize: EMOJI, lineHeight: EMOJI + 6, textAlign: 'center' },
});
