import React, { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { runOnJS } from "react-native-reanimated";
import { Pause, Play, X } from "lucide-react-native";
import type { Cell3DOptions, Cell3DPlayback } from "@/src/components/ui/cell3d/bridge";
import { Cell3DView } from "@/src/components/ui/cell3d/Cell3DView";
import type { Cell3DViewProps } from "@/src/components/ui/cell3d/cell3dViewTypes";
import { colors, radii, spacing } from "@/src/components/ui/kit";
import type { GcodeCheck } from "@/src/models/robotModels";

const OPTIONS: Cell3DOptions = { fit: "path", toggles: ["robot", "workcell", "ground"] };
const RATES = [1, 2, 5, 10, 50];
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Where the A axis is at a time in the run, when it isn't the tool (nothing in the picture shows it). */
function axisAt({ axis, fields, data }: NonNullable<GcodeCheck["path"]>, t: number): number | null {
  const a = fields.indexOf("a"), w = fields.length, time = fields.indexOf("t");
  if (a < 0 || !axis || axis === "tool") return null;
  let lo = 0, hi = data.length / w - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (data[mid * w + time] < t) lo = mid + 1; else hi = mid; }
  const from = Math.max(0, lo - 1), t0 = data[from * w + time], t1 = data[lo * w + time];
  const f = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 1;
  return data[from * w + a] + (data[lo * w + a] - data[from * w + a]) * f;
}

/**
 * The path in 3D with the robot and its cell, and a simulation of the run: play it, or drag through
 * it, and the robot in the picture follows. The real robot never moves.
 */
export function GcodePath3D({ path, axisUnit, lineText, height }: {
  path: NonNullable<GcodeCheck["path"]>;
  axisUnit: GcodeCheck["axisUnit"];
  /** What a line of the file says, for the caption while playing. */
  lineText: (line: number) => string;
  height: number;
}) {
  const [state, setState] = useState<Cell3DPlayback>({ t: null, playing: false, line: 0 });
  const [command, setCommand] = useState<Cell3DViewProps["play"]>(null);
  const [rate, setRate] = useState(1);
  const send = (c: Omit<NonNullable<Cell3DViewProps["play"]>, "n">) => setCommand(p => ({ ...c, n: (p?.n ?? 0) + 1 }));

  const total = path.data[path.data.length - path.fields.length + path.fields.indexOf("t")] || 0;
  const [width, setWidth] = useState(1);
  const seek = (x: number) => send({ t: Math.max(0, Math.min(1, x / width)) * total, playing: false });
  const drag = Gesture.Pan().minDistance(0)
    .onBegin(e => { runOnJS(seek)(e.x); })
    .onUpdate(e => { runOnJS(seek)(e.x); });

  const { t, playing, line } = state;
  const a = t === null ? null : axisAt(path, t);
  const at = t === null || !total ? 0 : Math.min(1, t / total);
  return (
    <View style={{ gap: spacing.xs }}>
      <Cell3DView style={[s.view, { height }]} persistKey="gcode" options={OPTIONS} path={path} play={command} onPlay={setState} />
      <View style={s.bar}>
        <TouchableOpacity style={s.play} onPress={() => send({ playing: !playing, rate })} activeOpacity={0.7} disabled={!total}
          accessibilityRole="button" accessibilityLabel={playing ? "Pause simulation" : "Simulate"}>
          {playing ? <Pause size={16} color={colors.onAccent} /> : <Play size={16} color={colors.onAccent} />}
        </TouchableOpacity>
        <GestureDetector gesture={drag}>
          <View style={s.hit} onLayout={e => setWidth(e.nativeEvent.layout.width || 1)} accessible accessibilityRole="adjustable" accessibilityLabel="Position in the simulation">
            <View style={s.track}><View style={[s.fill, { width: `${at * 100}%` }]} /></View>
            <View style={[s.thumb, { left: `${at * 100}%` }]} />
          </View>
        </GestureDetector>
        <Text style={s.time}>{clock(t ?? 0)} / {clock(total)}</Text>
        <TouchableOpacity style={s.rate} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`Simulation speed ${rate} times`}
          onPress={() => { const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length]; setRate(next); if (t !== null) send({ rate: next }); }}>
          <Text style={s.rateText}>{rate}×</Text>
        </TouchableOpacity>
      </View>
      {t !== null && (
        <View style={s.caption}>
          <Text style={s.captionText} numberOfLines={1}>{line > 0 ? `Line ${line}: ${lineText(line)}` : "Start"}</Text>
          {a !== null && <Text style={s.time}>A {Math.round(a)}{axisUnit === "mm" ? " mm" : "°"}</Text>}
          <TouchableOpacity style={s.close} onPress={() => send({ t: null })} hitSlop={8} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Back to the live robot">
            <X size={13} color={colors.textMuted} />
            <Text style={s.closeText}>Live robot</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const THUMB = 16;
const s = StyleSheet.create({
  view:    { borderRadius: radii.md, borderWidth: 1, borderColor: colors.border },
  bar:     { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  play:    { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  hit:     { flex: 1, minWidth: 40, height: 36, justifyContent: "center", marginHorizontal: THUMB / 2 },
  track:   { height: 5, borderRadius: 3, backgroundColor: colors.border, overflow: "hidden" },
  fill:    { height: 5, backgroundColor: colors.accent },
  thumb:   {
    position: "absolute", top: (36 - THUMB) / 2, marginLeft: -THUMB / 2, width: THUMB, height: THUMB, borderRadius: THUMB / 2,
    backgroundColor: colors.surface, borderWidth: 3, borderColor: colors.accent,
  },
  time:    { fontSize: 12, color: colors.textMuted, fontVariant: ["tabular-nums"] },
  rate:    { minWidth: 38, height: 30, borderRadius: radii.sm, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  rateText: { fontSize: 12, fontWeight: "700", color: colors.textSecondary },
  caption: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  captionText: { flex: 1, fontSize: 12.5, color: colors.textSecondary, fontFamily: "monospace" },
  close:   { flexDirection: "row", alignItems: "center", gap: 4 },
  closeText: { fontSize: 12, fontWeight: "600", color: colors.textMuted },
});
