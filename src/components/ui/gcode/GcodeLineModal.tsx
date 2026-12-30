import React, { useState } from "react";
import { Modal, Platform, Pressable, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Check, X } from "lucide-react-native";
import { ms } from "@/src/components/ui/builder/builderStyles";
import { colors, SegmentedControl } from "@/src/components/ui/kit";
import { useKeyboardStableCard } from "@/src/platform/keyboard";
import {
  describeLine, formCovers, type GcodeState, hasCode, isDisabledLine, modesOf, parseLine, setCode, setComment, setWord, stateAfter, toggleLine, wordOf,
} from "@/src/services/gcodeBlocks";

export type GcodeLineEdit = { text: string; before: GcodeState; isNew: boolean; problem?: string };

/**
 * Edits one line of G-code through fields for what it does. The line itself shows underneath only when
 * it holds something the fields don't, such as a second code or a comment, and for a Code step. Both
 * change the same text. Give it a new `key` for each line.
 */
export function GcodeLineModal({ edit, axisUnit, onSave, onClose }: {
  edit: GcodeLineEdit;
  /** What A is measured in; degrees unless the program's A is a linear axis. */
  axisUnit?: "deg" | "mm";
  onSave: (text: string) => void;
  onClose: () => void;
}) {
  const { before, isNew, problem } = edit;
  const [disabled] = useState(() => isDisabledLine(edit.text));
  const [text, setText] = useState(() => (disabled ? toggleLine(edit.text) : edit.text));
  const kb = useKeyboardStableCard(true);

  const p = parseLine(text);
  const block = describeLine(text, before);
  const [first] = useState(() => ({ kind: block.kind, title: block.title, modes: modesOf(p), showLine: !edit.text || !formCovers(p, block.kind) }));
  const { showLine } = first;
  // Without the line to type in, the form stays the one it opened as, whatever its fields are emptied to.
  const kind = showLine ? block.kind : first.kind;
  const showFields = !showLine || text.trim() !== "";
  const state = stateAfter(before, p);
  const unit = state.inches ? "in" : "mm";
  const [arcBy, setArcBy] = useState<"centre" | "radius">(wordOf(p, "R") !== undefined ? "radius" : "centre");

  const num = (letter: string, label: string, opts: { focus?: boolean; hint?: string } = {}) => (
    <NumberField key={letter} label={label} value={wordOf(p, letter) ?? ""} onChange={v => setText(t => setWord(t, letter, v))}
      focus={opts.focus && isNew} placeholder={opts.hint} />
  );
  const choice = (label: string, options: { label: string; code: string }[]) => (
    <>
      <Text style={[ms.fieldLabel, { marginTop: 14 }]}>{label}</Text>
      <SegmentedControl size="sm" style={{ marginTop: 6 }}
        options={options.map(o => ({ label: o.label, value: o.code }))}
        value={options.find(o => hasCode(p, o.code))?.code ?? ""}
        onChange={code => setText(t => setCode(t, options.map(o => o.code), code))} />
    </>
  );
  const row = (...fields: React.ReactNode[]) => <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>{fields}</View>;
  const axisLetter = wordOf(p, "C") !== undefined ? "C" : "A";
  const keep = state.absolute ? "same" : "0";

  let fields: React.ReactNode = null;
  switch (kind) {
    case "rapid": case "line": case "arc":
      fields = (
        <>
          {kind === "arc" && (
            <SegmentedControl size="sm" style={{ marginBottom: 14 }} options={[{ label: "Clockwise", value: "G2" }, { label: "Counter-clockwise", value: "G3" }]}
              value={state.motion === 3 ? "G3" : "G2"} onChange={code => setText(t => setCode(t, ["G2", "G3"], code))} />
          )}
          <Text style={ms.fieldLabel}>{state.absolute ? "MOVE TO" : "MOVE BY"}</Text>
          {row(num("X", `X (${unit})`, { focus: true, hint: keep }), num("Y", `Y (${unit})`, { hint: keep }), num("Z", `Z (${unit})`, { hint: keep }))}
          {kind === "arc" && (
            <>
              <Text style={[ms.fieldLabel, { marginTop: 14 }]}>SHAPE</Text>
              <SegmentedControl size="sm" style={{ marginTop: 6 }} options={[{ label: "By centre", value: "centre" }, { label: "By radius", value: "radius" }]}
                value={arcBy} onChange={v => {
                  setArcBy(v);
                  setText(t => (v === "radius" ? ["I", "J", "K"] : ["R"]).reduce((acc, l) => setWord(acc, l, ""), t));
                }} />
              {arcBy === "radius" ? row(num("R", `Radius (${unit})`)) : row(num("I", "Centre X (I)"), num("J", "Centre Y (J)"), num("K", "Centre Z (K)"))}
              {arcBy === "centre" && <Text style={ms.hintText}>Measured from where the arc starts.</Text>}
            </>
          )}
          {row(
            kind === "rapid" ? null : num("F", `Feed (${unit}/min)`, { hint: "same" }),
            num(axisLetter, `${axisLetter} (${axisUnit === "mm" ? unit : "°"})`, { hint: keep }),
          )}
        </>
      );
      break;
    case "wait":
      fields = row(num(wordOf(p, "P") === undefined && wordOf(p, "X") !== undefined ? "X" : "P", "Seconds", { focus: true }));
      break;
    case "zero":
      fields = (
        <>
          <Text style={[ms.hintText, { marginTop: 0 }]}>From here on, where the tool is now counts as this position.</Text>
          {row(num("X", `X (${unit})`), num("Y", `Y (${unit})`), num("Z", `Z (${unit})`))}
        </>
      );
      break;
    case "feed":
      fields = (
        <>
          <Text style={[ms.hintText, { marginTop: 0 }]}>Used by every straight move and arc after this, until the next F. Rapid moves have their own speed.</Text>
          {row(num("F", `Feed (${unit}/min)`, { focus: true }))}
        </>
      );
      break;
    case "units": case "distance": case "plane": case "setup": {
      const modes = showLine ? modesOf(p) : first.modes;
      fields = (
        <View style={{ marginTop: -14 }}>
          {modes.includes("units") && choice("UNITS", [{ label: "mm", code: "G21" }, { label: "Inches", code: "G20" }])}
          {modes.includes("distance") && choice("POSITIONS", [{ label: "Absolute", code: "G90" }, { label: "Relative", code: "G91" }])}
          {modes.includes("distance") && <Text style={ms.hintText}>Absolute positions are measured from the zero, relative ones from where the tool is.</Text>}
          {modes.includes("plane") && choice("ARCS IN", [{ label: "XY", code: "G17" }, { label: "ZX", code: "G18" }, { label: "YZ", code: "G19" }])}
          {modes.includes("feed") && row(num("F", `Feed (${unit}/min)`))}
        </View>
      );
      break;
    }
    case "spindle":
      fields = (
        <View style={{ marginTop: -14 }}>
          {choice("OUTPUT", [{ label: "On", code: "M3" }, { label: "Reversed", code: "M4" }, { label: "Off", code: "M5" }])}
          {!hasCode(p, "M5") && row(num("S", "Speed (S)"))}
          <Text style={ms.hintText}>Switches the output chosen on the Configure page. The speed is not sent, but 0 counts as off.</Text>
        </View>
      );
      break;
    case "coolant":
      fields = (
        <>
          <Text style={ms.fieldLabel}>OUTPUT</Text>
          <SegmentedControl size="sm" style={{ marginTop: 6 }} options={[{ label: "On", value: "M7" }, { label: "Off", value: "M9" }]}
            value={hasCode(p, "M9") ? "M9" : "M7"} onChange={code => setText(t => setCode(t, ["M7", "M8", "M9"], code))} />
          <Text style={ms.hintText}>Switches the coolant or torch output chosen on the Configure page.</Text>
        </>
      );
      break;
    case "tool": fields = row(num("T", "Tool number", { focus: true })); break;
    case "comment":
      fields = (
        <>
          <Text style={ms.fieldLabel}>TEXT</Text>
          <TextInput style={ms.input} value={p.comment} onChangeText={v => setText(t => setComment(t, v))} autoFocus={isNew}
            placeholder="What the next lines do" placeholderTextColor={colors.textFaint} accessibilityLabel="Comment" />
        </>
      );
      break;
  }

  const comment = kind === "comment" && showFields;
  const canSave = text.trim() !== "" && !(comment && !p.comment);
  const save = () => { if (canSave) { onSave(disabled ? toggleLine(text.trim()) : text.trim()); onClose(); } };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={ms.overlay} onPress={onClose}>
        <Pressable onLayout={kb.onCardLayout} style={[ms.card, kb.cardStyle]} onPress={() => {}}>
          <View style={ms.header}>
            <View style={{ width: 18 }} />
            <Text style={ms.title}>{!showLine && block.kind !== kind ? first.title : text.trim() ? block.title : "Code"}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Close">
              <X size={18} color={colors.textFaint} />
            </TouchableOpacity>
          </View>
          <ScrollView ref={kb.scrollRef} onScroll={kb.onScroll} scrollEventThrottle={16} style={{ flexShrink: 1, minHeight: 0 }}
            contentContainerStyle={{ paddingBottom: kb.contentPaddingBottom }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {!!problem && <Text style={[ms.fieldError, { marginTop: 0, marginBottom: 12 }]}>{problem}</Text>}
            {showFields && fields}
            {showLine && !comment && (
              <View key="line">
                <Text style={[ms.fieldLabel, { marginTop: fields && showFields ? 16 : 0 }]}>LINE</Text>
                <TextInput style={[ms.input, { fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }), fontSize: 14 }]}
                  value={text} onChangeText={t => setText(t.replace(/[\r\n]+/g, " "))} autoFocus={isNew && !edit.text}
                  autoCapitalize="none" autoCorrect={false} accessibilityLabel="Line of G-code"
                  placeholder="G1 X10 Y20 F600" placeholderTextColor={colors.textFaint} />
              </View>
            )}
          </ScrollView>
          <View style={ms.actions}>
            <TouchableOpacity style={ms.cancelBtn} onPress={onClose} activeOpacity={0.7}><Text style={ms.cancelText}>Cancel</Text></TouchableOpacity>
            <TouchableOpacity style={[ms.saveBtn, !canSave && { opacity: 0.4 }]} onPress={save} disabled={!canSave} activeOpacity={0.7}>
              <Check size={15} color={colors.onAccent} />
              <Text style={ms.saveText}>{isNew ? "Add" : "Save"}</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function NumberField({ label, value, onChange, focus, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; focus?: boolean; placeholder?: string;
}) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: 11, fontWeight: "600", color: colors.textMuted }} numberOfLines={1}>{label}</Text>
      <TextInput style={[ms.input, { marginTop: 3, paddingHorizontal: 10, minWidth: 0 }]} value={value} accessibilityLabel={label}
        onChangeText={t => { const v = t.replace(",", "."); if (/^[+-]?\d*\.?\d*$/.test(v)) onChange(v); }}
        keyboardType="numbers-and-punctuation" selectTextOnFocus autoFocus={focus} placeholder={placeholder} placeholderTextColor={colors.borderStrong} />
    </View>
  );
}
