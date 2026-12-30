import React, { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Check, ChevronDown, Cog, MoveHorizontal, RotateCcw, Settings2, Wrench } from "lucide-react-native";
import { BottomSheet } from "@/src/components/ui/BottomSheet";
import { ms } from "@/src/components/ui/builder/builderStyles";
import { colors, IconTile, spacing } from "@/src/components/ui/kit";
import type { GcodeAxisFields } from "@/src/models/robotModels";
import { useConnected } from "@/src/providers/RobotProvider";
import { robotClient } from "@/src/services/RobotConnectService";

type AuxAxis = { deviceId: string; axis: number; name: string; device: string; linear: boolean };
export type GcodeAxes = {
  /** The auxiliary axes with a type (Rotary or Linear). */
  aux: AuxAxis[];
  /** What the robot's own setting is; null on an older controller. */
  robot: GcodeAxisFields | null;
  /** "Joint 4" on an arm, "RZ" on a CNC. */
  joint: string;
  loaded: boolean;
  refresh: () => void;
};

/** What A can drive on this robot. */
export function useGcodeAxes(): GcodeAxes {
  const connected = useConnected();
  const [state, setState] = useState<Omit<GcodeAxes, "refresh">>({ aux: [], robot: null, joint: "Joint 4", loaded: false });
  const refresh = useCallback(() => {
    Promise.all([robotClient.getRobotConfig(), robotClient.getAuxConfig()]).then(([c, ack]: [any, any]) => {
      const config = typeof ack?.config === "string" ? JSON.parse(ack.config) : ack?.config;
      setState({
        aux: (config?.devices ?? []).flatMap((d: any) => (d.axes ?? [])
          .filter((a: any) => a.axisType === "Rotary" || a.axisType === "Linear")
          .map((a: any) => ({ deviceId: d.id, axis: a.axisIndex, name: a.name || `Axis ${a.axisIndex}`, device: d.name || d.id, linear: a.axisType === "Linear" }))),
        robot: c.gcodeAxisDeviceId === undefined ? null
          : c.gcodeAxisDeviceId ? { gcodeAxis: "aux", auxDeviceId: c.gcodeAxisDeviceId, auxAxisIndex: c.gcodeAxisIndex ?? 0 }
          : { gcodeAxis: c.joint4Separate ? "joint4" : "tool" },
        joint: c.robotType === "CNC4Axis" ? "RZ" : "Joint 4",
        loaded: true,
      });
    }).catch(() => {});
  }, []);
  useEffect(() => { if (connected) refresh(); }, [connected, refresh]);
  return { ...state, refresh };
}

const auxOf = (v: GcodeAxisFields, axes: GcodeAxes) => axes.aux.find(a => a.deviceId === v.auxDeviceId && a.axis === (v.auxAxisIndex ?? 0));

/** A choice's short name, and whether it can't be used any more. */
export function gcodeAxisName(v: GcodeAxisFields, axes: GcodeAxes): { name: string; missing: boolean } {
  switch (v.gcodeAxis ?? "default") {
    case "tool":   return { name: "Tool", missing: false };
    case "joint4": return { name: `${axes.joint} on its own`, missing: false };
    case "aux":    return { name: auxOf(v, axes)?.name ?? (axes.loaded ? "Missing axis" : "Auxiliary axis"), missing: axes.loaded && !auxOf(v, axes) };
    default:       return { name: axes.robot ? `Robot's setting (${gcodeAxisName(axes.robot, axes).name})` : "Robot's setting", missing: false };
  }
}

export function GcodeAxisSheet({ visible, onClose, value, axes, onChoose, forRobot }: {
  visible: boolean; onClose: () => void;
  value: GcodeAxisFields; axes: GcodeAxes;
  onChoose: (next: GcodeAxisFields) => void | Promise<void>;
  /** The robot's own setting rather than one program's. */
  forRobot?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const close = () => { setError(null); onClose(); };
  const choose = async (next: GcodeAxisFields) => {
    try { await onChoose(next); close(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const row = (Icon: typeof Cog, label: string, sub: string, next: GcodeAxisFields) => {
    const on = (value.gcodeAxis ?? "default") === (next.gcodeAxis ?? "default")
      && (next.gcodeAxis !== "aux" || (value.auxDeviceId === next.auxDeviceId && (value.auxAxisIndex ?? 0) === next.auxAxisIndex));
    return (
      <TouchableOpacity key={`${next.gcodeAxis}:${next.auxDeviceId}:${next.auxAxisIndex}`} style={s.row} onPress={() => choose(next)} activeOpacity={0.7}
        accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ selected: on }}>
        <IconTile size={36} color={on ? colors.accentSoft : colors.background}><Icon size={18} color={on ? colors.accent : colors.textMuted} /></IconTile>
        <View style={{ flex: 1 }}>
          <Text style={s.label}>{label}</Text>
          <Text style={s.sub}>{sub}</Text>
        </View>
        {on && <Check size={18} color={colors.accent} />}
      </TouchableOpacity>
    );
  };

  const inText = axes.joint === "RZ" ? "RZ" : "joint 4";
  return (
    <BottomSheet visible={visible} onClose={close} title="A Axis">
      <Text style={s.intro}>What an A or C in the G-code moves.</Text>
      {!!error && <Text style={s.error}>{error}</Text>}
      {!forRobot && row(Settings2, "Robot's setting", axes.robot ? `Now ${gcodeAxisName(axes.robot, axes).name}. Set on the Configure page` : "Set on the Configure page", {})}
      {row(Wrench, "Tool", `Turns the tool with ${inText}`, { gcodeAxis: "tool" })}
      {row(Cog, `${axes.joint} on its own`,
        `The ${inText} motor drives something other than the tool. ${forRobot ? "Every program and jogging use it this way." : "Only while this program runs."}`,
        { gcodeAxis: "joint4" })}
      {axes.aux.map(a => row(a.linear ? MoveHorizontal : RotateCcw, a.name, `${a.linear ? "Linear" : "Rotary"} axis on ${a.device}, in ${a.linear ? "mm" : "degrees"}`,
        { gcodeAxis: "aux", auxDeviceId: a.deviceId, auxAxisIndex: a.axis }))}
      {axes.loaded && axes.aux.length === 0 && <Text style={s.hint}>An auxiliary axis shows here once its type is set to Rotary or Linear on the I/O page.</Text>}
    </BottomSheet>
  );
}

/** The A axis as a form field that opens the sheet. */
export function GcodeAxisField({ value, onChange }: { value: GcodeAxisFields; onChange: (v: GcodeAxisFields) => void }) {
  const axes = useGcodeAxes();
  const [open, setOpen] = useState(false);
  const { name, missing } = gcodeAxisName(value, axes);
  return (
    <>
      <TouchableOpacity style={[ms.input, { flexDirection: "row", alignItems: "center" }]} onPress={() => setOpen(true)} activeOpacity={0.75}
        accessibilityRole="button" accessibilityLabel={`A axis: ${name}`}>
        <Text style={{ flex: 1, fontSize: 15, color: missing ? colors.danger : colors.text }}>{name}</Text>
        <ChevronDown size={16} color={colors.textFaint} />
      </TouchableOpacity>
      <GcodeAxisSheet visible={open} onClose={() => setOpen(false)} value={value} axes={axes}
        onChoose={v => onChange({ gcodeAxis: undefined, auxDeviceId: undefined, auxAxisIndex: undefined, ...v })} />
    </>
  );
}

const s = StyleSheet.create({
  intro: { fontSize: 13, color: colors.textMuted, marginBottom: spacing.xs },
  row:   { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm, minHeight: 52 },
  label: { fontSize: 15, fontWeight: "600", color: colors.text },
  sub:   { fontSize: 12, color: colors.textMuted, marginTop: 1 },
  hint:  { fontSize: 12, color: colors.textMuted, marginTop: spacing.sm },
  error: { fontSize: 13, color: colors.danger, marginBottom: spacing.sm },
});
