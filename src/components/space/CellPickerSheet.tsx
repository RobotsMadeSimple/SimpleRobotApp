import React, { useEffect, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Check, CircleOff, Package } from "lucide-react-native";
import { BottomSheet } from "@/src/components/ui/BottomSheet";
import { colors, IconTile, spacing } from "@/src/components/ui/kit";
import { robotClient } from "@/src/services/RobotConnectService";

type Cell = { id: string; name: string; tools: number; fixtures: number };

/** Chooses the workcell that every 3D view shows, or none. */
export function CellPickerSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [cells, setCells] = useState<Cell[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    robotClient.sendCommand("GetCells")
      .then((ack: any) => { setCells(Array.isArray(ack?.cells) ? ack.cells : []); setActive(ack?.activeCellId ?? null); setError(null); })
      .catch(e => setError(e instanceof Error ? e.message : String(e)));
  }, [visible]);

  const choose = async (id: string | null) => {
    try { await robotClient.sendCommand("SetActiveCell", { id }); setActive(id); onClose(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const row = (key: string, Icon: typeof Package, label: string, sub: string, on: boolean, onPress: () => void) => (
    <TouchableOpacity key={key} style={s.row} onPress={onPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }}>
      <IconTile size={36} color={on ? colors.accentSoft : colors.background}><Icon size={18} color={on ? colors.accent : colors.textMuted} /></IconTile>
      <View style={{ flex: 1 }}>
        <Text style={s.label} numberOfLines={1}>{label}</Text>
        <Text style={s.sub}>{sub}</Text>
      </View>
      {on && <Check size={18} color={colors.accent} />}
    </TouchableOpacity>
  );

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Workcell">
      {!!error && <Text style={s.error}>{error}</Text>}
      {row("none", CircleOff, "No workcell", "Just the robot", active === null, () => choose(null))}
      {cells.map(c => row(c.id, Package, c.name, `${c.fixtures} ${c.fixtures === 1 ? "prop" : "props"}`, c.id === active, () => choose(c.id)))}
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  row:   { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm, minHeight: 52 },
  label: { fontSize: 15, fontWeight: "600", color: colors.text },
  sub:   { fontSize: 12, color: colors.textMuted, marginTop: 1 },
  error: { fontSize: 13, color: colors.danger, marginBottom: spacing.sm },
});
