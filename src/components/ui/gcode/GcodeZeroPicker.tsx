import React, { useState } from "react";
import { Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { ChevronDown, X } from "lucide-react-native";
import { ms } from "@/src/components/ui/builder/builderStyles";
import { colors } from "@/src/components/ui/kit";
import type { GcodeZeroFields } from "@/src/models/robotModels";
import { useLocals, useRobotStatusValue } from "@/src/providers/RobotProvider";

type Choice = { key: string; title: string; subtitle: string; selected: boolean; missing?: boolean; value: GcodeZeroFields };

/** Where the G-code's X0 Y0 Z0 can be: the robot's zero, the tool, or one of the local frames. */
export function useGcodeZeroChoices(value: GcodeZeroFields): { choices: Choice[]; selected: Choice } {
  const locals = useLocals();
  const activeLocal = useRobotStatusValue(s => s.activeLocal);
  const mode = value.gcodeZero ?? (value.localId || value.localName ? "local" : "active");
  const isLocal = (l: { id?: string; name: string }) =>
    mode === "local" && (value.localId ? l.id === value.localId : l.name === value.localName);

  const choices: Choice[] = [
    // The step's default; offered only where it is in use (a step written as text or by a script).
    ...(mode === "active" ? [{
      key: "active", title: "Active local frame",
      subtitle: activeLocal ? `Now ${activeLocal}` : "None is active: uses the robot's zero",
      selected: true, value: { gcodeZero: "active" } as GcodeZeroFields,
    }] : []),
    {
      key: "robot", title: "Robot zero", subtitle: "X, Y and Z are the robot's own coordinates",
      selected: mode === "robot", value: { gcodeZero: "robot" },
    },
    {
      key: "current", title: "Where the tool is", subtitle: "Jog to the part's zero, then run",
      selected: mode === "current", value: { gcodeZero: "current" },
    },
    ...locals.map(l => ({
      key: `local-${l.id ?? l.name}`, title: l.name,
      subtitle: `Local frame at X${round(l.x)} Y${round(l.y)} Z${round(l.z)}`,
      selected: isLocal(l), value: { gcodeZero: "local", localId: l.id, localName: l.name } as GcodeZeroFields,
    })),
  ];
  if (mode === "local" && !locals.some(isLocal)) {
    choices.push({ key: "missing", title: value.localName || "Local frame", subtitle: "This local frame no longer exists", selected: true, missing: true, value });
  }
  return { choices, selected: choices.find(c => c.selected) ?? choices[0] };
}

export function GcodeZeroModal({ visible, value, onChange, onClose }: {
  visible: boolean;
  value: GcodeZeroFields;
  onChange: (v: GcodeZeroFields) => void;
  onClose: () => void;
}) {
  const { choices } = useGcodeZeroChoices(value);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={ms.overlay} onPress={onClose}>
        <Pressable style={[ms.card, { maxHeight: "70%", paddingBottom: 12 }]} onPress={() => {}}>
          <View style={[ms.header, { marginBottom: 8 }]}>
            <View style={{ width: 18 }} />
            <Text style={ms.title}>Zero</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Close">
              <X size={18} color={colors.textFaint} />
            </TouchableOpacity>
          </View>
          <Text style={{ fontSize: 12, lineHeight: 17, color: colors.textMuted, paddingBottom: 8 }}>
            Where X0 Y0 Z0 of the G-code sits. Teach a local frame on the part to use the same zero every time.
          </Text>
          <ScrollView showsVerticalScrollIndicator={false}>
            {choices.map((c, i) => (
              <TouchableOpacity key={c.key} activeOpacity={0.7}
                style={[ms.row, i < choices.length - 1 && ms.rowBorder, c.selected && ms.rowActive, { paddingHorizontal: 8 }]}
                onPress={() => { onChange({ localId: undefined, localName: undefined, ...c.value }); onClose(); }}
                accessibilityRole="radio" accessibilityState={{ selected: c.selected }}>
                <View style={[ms.radioRing, c.selected && ms.radioRingActive]}>{c.selected && <View style={ms.radioDot} />}</View>
                <View style={ms.rowText}>
                  <Text style={[ms.rowLabel, c.selected && ms.rowLabelActive]}>{c.title}</Text>
                  <Text style={ms.rowDesc}>{c.subtitle}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** The zero as a form field that opens the selector. */
export function GcodeZeroField({ value, onChange }: { value: GcodeZeroFields; onChange: (v: GcodeZeroFields) => void }) {
  const [open, setOpen] = useState(false);
  const { selected } = useGcodeZeroChoices(value);
  return (
    <>
      <TouchableOpacity style={[ms.input, { flexDirection: "row", alignItems: "center" }]} onPress={() => setOpen(true)} activeOpacity={0.75}
        accessibilityRole="button" accessibilityLabel={`Zero: ${selected.title}`}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 15, color: selected.missing ? colors.danger : colors.text }}>{selected.title}</Text>
          <Text style={ms.rowDesc}>{selected.subtitle}</Text>
        </View>
        <ChevronDown size={16} color={colors.textFaint} />
      </TouchableOpacity>
      <GcodeZeroModal visible={open} value={value} onChange={onChange} onClose={() => setOpen(false)} />
    </>
  );
}

const round = (v: number) => Math.round(v * 10) / 10;
