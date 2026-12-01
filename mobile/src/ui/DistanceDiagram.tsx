// A one-line diagram of what the game measures, for the Location onboarding step (bug report #22):
// the vicinity map's crosshair (you) on the left, its dashed line, and fries (the nearest
// McDonald's) on the right. No box, no grid: just the iconography, abstracted.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { dashes } from '@/lib/minimap';
import { Crosshair } from './MiniMap';
import { colors } from './theme';

const HEIGHT = 40;
const EMOJI = 24;
const CROSS_W = 28; // the crosshair is 2 × MiniMap CROSS wide

export function DistanceDiagram() {
  const [w, setW] = useState(0);
  const y = HEIGHT / 2;
  const me = { x: CROSS_W / 2, y };
  const fries = { x: w - EMOJI / 2 - 2, y };
  return (
    <View style={s.wrap} accessible accessibilityLabel="Diagram: a line from you to the nearest McDonald's"
      onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))}>
      {w > 0 ? (
        <>
          {dashes({ x: me.x + CROSS_W / 2 + 4, y }, { x: fries.x - EMOJI / 2 - 6, y }).map((d, i) => (
            <View key={i} style={[s.dash, { left: d.x - d.len / 2, top: d.y - 0.5, width: d.len, transform: [{ rotate: `${d.deg}deg` }] }]} />
          ))}
          <Crosshair p={me} />
          <Text style={[s.fries, { left: fries.x - (EMOJI + 4) / 2, top: y - (EMOJI + 4) / 2 }]}>🍟</Text>
        </>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { height: HEIGHT },
  dash: { position: 'absolute', height: 1, backgroundColor: colors.ink },
  fries: { position: 'absolute', width: EMOJI + 4, fontSize: EMOJI, lineHeight: EMOJI + 4, textAlign: 'center' },
});
