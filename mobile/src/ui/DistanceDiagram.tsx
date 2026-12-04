// What the game measures, drawn the same way as on the splash page (web/index.html, svg.diagram):
// a solid dot labeled YOU on the left, a dashed line, and the McFarthest burger mark labeled
// McDONALD'S on the right. Used on the Location onboarding step and the "Location is off" screen.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect } from 'react-native-svg';
import { brand } from './kit';
import { colors, fonts } from './theme';

const HEIGHT = 76;
const LINE_Y = 24;
const DOT_R = 11;
const DOT_X = 24;
// The splash page's burger mark paths, in their own units (bounding box x 26-598, y 23-480).
const BURGER_W = 572;
const BURGER_CX = 312;
const BURGER_CY = 251.5;
const SCALE = 0.077; // about 44pt wide
const BURGER_INSET = 44; // burger centre, in from the right edge

export function DistanceDiagram() {
  const [w, setW] = useState(0);
  const burgerX = w - BURGER_INSET;
  return (
    <View style={s.wrap} accessible accessibilityLabel="Diagram: a dashed line from you to the nearest McDonald's"
      onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))}>
      {w > 0 ? (
        <>
          <Svg width={w} height={HEIGHT}>
            <Line x1={DOT_X} y1={LINE_Y} x2={burgerX - (BURGER_W * SCALE) / 2 - 6} y2={LINE_Y}
              stroke={colors.ink} strokeWidth={2} strokeDasharray="8 8" />
            <Circle cx={DOT_X} cy={LINE_Y} r={DOT_R} fill={colors.ink} />
            <G transform={`translate(${burgerX - BURGER_CX * SCALE} ${LINE_Y - BURGER_CY * SCALE}) scale(${SCALE})`}>
              <Path fill={colors.ink} d="M55 223a257 200 0 0 1 515 0z" />
              <Rect x={26} y={266} width={572} height={85} rx={42.5} fill={colors.ink} />
              <Path fill={colors.ink} d="M55 395h515v30a55 55 0 0 1-55 55H110a55 55 0 0 1-55-55z" />
            </G>
          </Svg>
          <Text style={[s.label, { left: DOT_X - 50 }]}>You</Text>
          <Text style={[s.label, { left: burgerX - 50 }]}>{brand("McDonald's")}</Text>
        </>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { height: HEIGHT },
  label: { ...fonts.condensed, fontSize: 16, letterSpacing: 1, position: 'absolute', top: LINE_Y + 24, width: 100, textAlign: 'center', color: colors.ink },
});
