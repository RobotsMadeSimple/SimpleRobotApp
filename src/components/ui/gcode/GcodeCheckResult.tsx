import React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { CheckCircle2, Info, XCircle } from "lucide-react-native";
import { colors, radii, spacing } from "@/src/components/ui/kit";
import { gcodeSummary } from "@/src/services/gcodeProgram";
import type { GcodeCheckState } from "./useGcodeCheck";

/** What the check found: the problem to fix, or the size and time of the run, then any notes. */
export function GcodeCheckResult({ state }: { state: GcodeCheckState }) {
  const { check, checking, failure } = state;
  if (failure) return <Row tone="danger" text={failure} />;
  if (!check) {
    return checking ? (
      <View style={s.row}><ActivityIndicator size="small" color={colors.accent} /><Text style={s.text}>Checking…</Text></View>
    ) : null;
  }

  const summary = gcodeSummary(check);

  return (
    <View style={[s.wrap, checking && { opacity: 0.6 }]}>
      {!check.valid
        ? <Row tone="danger" text={check.error ?? "This G-code can't be run"} />
        : check.moves > 0 && <Row tone="success" text={`Ready to run · ${summary}`} />}
      {check.notes.map(n => <Row key={n} tone="note" text={n} />)}
    </View>
  );
}

const TONES = {
  danger:  { icon: XCircle,       color: colors.danger,    bg: colors.dangerSoft },
  success: { icon: CheckCircle2,  color: colors.success,   bg: colors.successSoft },
  note:    { icon: Info,          color: colors.textMuted, bg: colors.surfaceMuted },
} as const;

function Row({ tone, text }: { tone: keyof typeof TONES; text: string }) {
  const t = TONES[tone];
  return (
    <View style={[s.row, { backgroundColor: t.bg }]}>
      <t.icon size={16} color={t.color} style={s.icon} />
      <Text style={[s.text, tone !== "note" && { color: t.color, fontWeight: "600" }]}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: spacing.sm },
  row:  { flexDirection: "row", gap: spacing.sm, padding: spacing.sm + 2, borderRadius: radii.md },
  icon: { marginTop: 1 },
  text: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.textSecondary },
});
