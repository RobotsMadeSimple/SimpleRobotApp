import React, { useEffect, useRef, useState } from "react";
import { Modal, Platform, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Check, SquarePen } from "lucide-react-native";
import { ProblemList, ProblemStrip, textViewStyles as styles, ToolButton } from "@/src/components/ui/builder/TextProgramView";
import { CodeEditor } from "@/src/components/ui/code-editor/CodeEditor";
import type { CodeEditorHandle } from "@/src/components/ui/code-editor/codeEditorTypes";
import { KeyRow } from "@/src/components/ui/code-editor/KeyRow";
import { colors } from "@/src/components/ui/kit";
import type { TextProblem } from "@/src/models/robotModels";
import { useKeyboardTop } from "@/src/platform/keyboard";
import { parseLine, START_STATE, stateAfter } from "@/src/services/gcodeBlocks";
import { GcodeBlockPicker } from "./GcodeBlockPicker";
import type { GcodeBlockType } from "./gcodeBlockTypes";
import { type GcodeLineEdit, GcodeLineModal } from "./GcodeLineModal";

/**
 * The G-code as text, laid out like the program builder's text view: edited in the page on a
 * computer; on a phone a preview that opens full screen, where the keyboard leaves room.
 */
export function GcodeTextView({ value, onChange, problems, openAtLine, axisUnit }: {
  axisUnit?: "deg" | "mm";
  value: string;
  onChange: (text: string) => void;
  problems: TextProblem[];
  /** Go to this line on mount. */
  openAtLine?: number;
}) {
  const { width, height } = useWindowDimensions();
  const fullOnly = Platform.OS !== "web" || width < 700;
  const insets = useSafeAreaInsets();
  const kbTop = useKeyboardTop();
  const inline = useRef<CodeEditorHandle>(null), full = useRef<CodeEditorHandle>(null);
  // An editor keeps its own text; `shown` is what the page's one has, so only changes made
  // elsewhere (undo, a file opened, the full-screen editor) are sent to it.
  const [initial] = useState(value);
  const shown = useRef(value);
  const [fullscreen, setFullscreen] = useState<{ text: string; line: number } | null>(null);
  const top = useRef(1);

  useEffect(() => {
    if (fullscreen || shown.current === value) return;
    shown.current = value;
    inline.current?.setText(value, true);
  }, [value, fullscreen]);

  const editInline = (text: string) => { shown.current = text; onChange(text); };
  const openFull = (line = top.current) => setFullscreen({ text: value, line });
  const jump = (p: TextProblem) => { if (fullOnly) openFull(p.line); else inline.current?.jumpTo(p.line, p.col, true); };

  // The full-screen editor ends at the keyboard's top; bring the line being typed back into it.
  const fullHeight = Math.max(200, kbTop ?? height);
  useEffect(() => {
    if (!fullscreen) return;
    const t = setTimeout(() => full.current?.send({ type: "scrollCursorIntoView" }), 120);
    return () => clearTimeout(t);
  }, [fullscreen, fullHeight]);

  // ── Add Step: goes in below the cursor's line, or on it when that line is blank ──

  const cursor = useRef<number | null>(null); // null = not placed yet, so the end of the file
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState<GcodeLineEdit | null>(null);
  const editor = () => (fullOnly ? full : inline).current;
  const lastLine = useRef(1);
  const onCursor = (line: number) => { lastLine.current = line; if (cursor.current !== null) cursor.current = line; };
  const onFocus = (focused: boolean) => { if (focused && cursor.current === null) cursor.current = lastLine.current; };

  function insert(line: string) {
    // After the modal has closed: it hands focus back to the button that opened it.
    setTimeout(() => {
      if (cursor.current === null) editor()?.jumpTo(Number.MAX_SAFE_INTEGER);
      editor()?.insertSnippet(line.replace(/[{}]/g, "\\$&") + "${}", true); // ${} = where the cursor ends up
    }, 400);
  }
  function pick(b: GcodeBlockType) {
    if (b.ready) { insert(b.code); return; }
    // The new line starts in whatever the lines above it left switched on.
    const before = value.split("\n").slice(0, cursor.current ?? undefined).reduce((s, l) => stateAfter(s, parseLine(l)), START_STATE);
    setAdding({ text: b.code, before, isNew: true });
  }
  const keys = <KeyRow language="gcode" send={cmd => editor()?.send(cmd)} onInsertStep={() => setPicking(true)} />;
  const addStep = (
    <>
      <GcodeBlockPicker visible={picking} onPick={pick} onClose={() => setPicking(false)} />
      {adding && <GcodeLineModal edit={adding} axisUnit={axisUnit} onSave={insert} onClose={() => setAdding(null)} />}
    </>
  );

  const lineCount = value.split("\n").length;
  const count = <Text style={{ fontSize: 12, color: colors.textMuted }}>{lineCount.toLocaleString()} {lineCount === 1 ? "line" : "lines"}</Text>;
  const inlineHeight = fullOnly
    ? Math.min(Math.max(160, lineCount * 21.7 + 16), Math.round(height * 0.55))
    : Math.max(340, Math.min(height - 340, 900));

  return (
    <View style={styles.card}>
      {fullOnly && (
        <View style={styles.toolbar}>
          {count}
          <View style={{ flex: 1 }} />
          <ToolButton label="Edit" icon={SquarePen} primary onPress={() => openFull()} />
        </View>
      )}
      <View style={[styles.editorWrap, { height: inlineHeight }]}>
        <CodeEditor ref={inline} language="gcode" initialText={initial} style={StyleSheet.absoluteFill} problems={problems}
          readOnly={fullOnly} onChange={fullOnly ? undefined : editInline} onTapLine={fullOnly ? line => openFull(line) : undefined}
          onViewport={line => { top.current = line; }} onCursor={fullOnly ? undefined : onCursor} onFocusChange={fullOnly ? undefined : onFocus}
          onReady={openAtLine ? () => { setTimeout(() => inline.current?.jumpTo(openAtLine, 1, !fullOnly), 60); } : undefined} />
      </View>
      {!fullOnly && keys}
      {!fullscreen && addStep}
      <ProblemList problems={problems} counts={{ errors: problems.length, warnings: 0 }} onSelect={jump} />

      {fullOnly && (
        <Modal visible={!!fullscreen} animationType="slide" onRequestClose={() => setFullscreen(null)} statusBarTranslucent>
          <View style={[styles.full, { height: fullHeight }]}>
            <View style={{ height: Platform.OS === "web" ? 0 : insets.top }} />
            <View style={styles.fullHeader}>
              <TouchableOpacity onPress={() => setFullscreen(null)} style={styles.doneBtn} accessibilityRole="button" accessibilityLabel="Done editing">
                <Check size={16} color={colors.onAccent} />
                <Text style={styles.doneText}>Done</Text>
              </TouchableOpacity>
              {count}
            </View>
            <View style={{ flex: 1 }}>
              {fullscreen && (
                <CodeEditor ref={full} language="gcode" initialText={fullscreen.text} style={StyleSheet.absoluteFill} problems={problems} onChange={onChange}
                  onCursor={onCursor} onFocusChange={onFocus}
                  onReady={() => { setTimeout(() => full.current?.send({ type: "jumpTo", line: fullscreen.line, focus: true }), 60); }} />
              )}
            </View>
            <ProblemStrip problems={problems} onSelect={p => full.current?.jumpTo(p.line, p.col, true)} />
            {keys}
            {kbTop == null && Platform.OS !== "web" && <View style={{ height: insets.bottom }} />}
          </View>
          {fullscreen && addStep}
        </Modal>
      )}
    </View>
  );
}
