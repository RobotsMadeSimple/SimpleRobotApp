import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";
import { colors, radii, spacing } from "@/src/components/ui/kit";
import type { GcodeCheck } from "@/src/models/robotModels";

const PAD = 14;

/** The path from above: cuts solid, rapids dashed, and the file's zero with its X and Y axes. */
export function GcodePreview({ check, height = 200 }: { check: GcodeCheck; height?: number }) {
  const [width, setWidth] = useState(0);

  const drawing = useMemo(() => {
    if (!width) return null;
    let minX = 0, minY = 0, maxX = 0, maxY = 0; // the zero is always in view
    for (const path of check.cutPaths.length ? check.cutPaths : check.rapidPaths) {
      for (let i = 0; i + 1 < path.length; i += 2) {
        minX = Math.min(minX, path[i]);     maxX = Math.max(maxX, path[i]);
        minY = Math.min(minY, path[i + 1]); maxY = Math.max(maxY, path[i + 1]);
      }
    }
    const w = Math.max(maxX - minX, 1), h = Math.max(maxY - minY, 1);
    const scale = Math.min((width - 2 * PAD) / w, (height - 2 * PAD) / h);
    const x0 = (width - w * scale) / 2, y0 = (height - h * scale) / 2;
    const X = (x: number) => x0 + (x - minX) * scale;
    const Y = (y: number) => height - y0 - (y - minY) * scale; // Y points up
    const d = (paths: number[][]) => paths.map(p => {
      let out = "";
      for (let i = 0; i + 1 < p.length; i += 2) out += `${i ? "L" : "M"}${X(p[i]).toFixed(1)} ${Y(p[i + 1]).toFixed(1)}`;
      return out;
    }).join("");
    return { cuts: d(check.cutPaths), rapids: d(check.rapidPaths), zero: { x: X(0), y: Y(0) } };
  }, [check, width, height]);

  return (
    <View style={s.wrap}>
      <View style={[s.box, { height }]} onLayout={e => setWidth(e.nativeEvent.layout.width)}
        accessible accessibilityRole="image" accessibilityLabel="The path seen from above">
        {drawing && (
          <Svg width={width} height={height}>
            <Path d={drawing.rapids} stroke={colors.borderStrong} strokeWidth={1} strokeDasharray="4 3" fill="none" />
            <Path d={drawing.cuts} stroke={colors.accent} strokeWidth={1.5} strokeLinejoin="round" fill="none" />
            <Line x1={drawing.zero.x} y1={drawing.zero.y} x2={drawing.zero.x + 22} y2={drawing.zero.y} stroke={colors.danger} strokeWidth={2} />
            <Line x1={drawing.zero.x} y1={drawing.zero.y} x2={drawing.zero.x} y2={drawing.zero.y - 22} stroke={colors.success} strokeWidth={2} />
            <Circle cx={drawing.zero.x} cy={drawing.zero.y} r={3} fill={colors.text} />
          </Svg>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap:   { gap: spacing.xs },
  box:    { borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceMuted, overflow: "hidden" },
});
