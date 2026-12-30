import { StepIcon, stepLabel, STEP_THEME } from "@/src/components/ui/builder/stepUtils";
import type { BreakpointsView } from "@/src/components/ui/builder/useBreakpoints";
import { GCODE_THEME } from "@/src/components/ui/gcode/gcodeBlockTypes";
import { colors, InfoTip, spacing } from "@/src/components/ui/kit";
import type { Point, ProgramStep } from "@/src/models/robotModels";
import { walkSteps } from "@/src/models/stepTree";
import { blockOf, type GcodeRow, linesOf, rowsOf } from "@/src/services/gcodeBlocks";
import { robotClient } from "@/src/services/RobotConnectService";
import { X } from "lucide-react-native";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

// The monitor's step list (controller docs/program-language.md §7.3): the program's steps as a
// tree, the one the controller reports (currentStepId / pausedAtStepId) highlighted and scrolled
// into view, and a breakpoint dot in the rail of every step. Breakpoints are per device, per
// program id (useBreakpoints) — the monitor passes them with the run and pushes changes live.
// A G-code step lists the lines of its G-code, so the line being run can be followed too.

export type TraceHighlight = "running" | "paused" | "error";

const HIGHLIGHT: Record<TraceHighlight, { bg: string; bar: string; tag: string; tagColor: string }> = {
  running: { bg: colors.successSoft, bar: colors.success, tag: "NOW",    tagColor: colors.success },
  paused:  { bg: colors.warningSoft, bar: colors.warning, tag: "NEXT",   tagColor: colors.warning },
  error:   { bg: colors.dangerSoft,  bar: colors.danger,  tag: "FAILED", tagColor: colors.danger },
};

type Props = {
  steps: ProgramStep[];
  points?: Point[];
  /** The step to highlight (and how), e.g. the paused-at step. */
  highlightId?: string | null;
  highlight?: TraceHighlight | null;
  /** The controller's text for the current step ("Lines 5 to 20" while one path covers several lines). */
  description?: string;
  /** Null hides the breakpoint rail (background programs never stop at breakpoints). */
  breakpoints: BreakpointsView | null;
  /** Fill the parent's height (desktop column) instead of a fixed-height box. */
  fill?: boolean;
};

/** Every row has this height, so a G-code file of any length only draws the rows in view. */
const ROW = 36;
const SPARE = 15;

type Row = { step: ProgramStep; depth: number; line?: undefined } | { step: ProgramStep; depth: number; line: GcodeRow };

/** The G-code of every G-code step, by step id: typed into the step, or read from its file. */
function useGcodeRows(steps: ProgramStep[]): Record<string, GcodeRow[]> {
  const [rows, setRows] = useState<Record<string, GcodeRow[]>>({});
  useEffect(() => {
    let live = true;
    for (const { step } of walkSteps(steps)) {
      if (step.type !== "GcodeProgram") continue;
      (step.gcodeFile ? robotClient.getGcodeFile(step.gcodeFile) : Promise.resolve(step.gcodeText ?? ""))
        .then(text => { if (live) setRows(prev => ({ ...prev, [step.id]: rowsOf(linesOf(text)) })); })
        .catch(() => { /* the step itself still shows */ });
    }
    return () => { live = false; };
  }, [steps]);
  return rows;
}

/** A running G-code line's id is its step's id, the line and a count: "abc#12.3". */
function gcodeLineOf(id: string | null | undefined, description: string | undefined) {
  const m = /^(.*)#(\d+)\.\d+$/.exec(id ?? "");
  if (!m) return null;
  const from = Number(m[2]);
  const range = /^Lines (\d+) to (\d+)$/.exec(description ?? "");
  return { stepId: m[1], from, to: range && Number(range[1]) === from ? Number(range[2]) : from };
}

export function ProgramStepTrace({ steps, points, highlightId, highlight, description, breakpoints: allBreakpoints, fill }: Props) {
  const gcode = useGcodeRows(steps);
  // A program that is one G-code file is just its lines: there is nothing else to name or stop at.
  const only = steps.length === 1 && steps[0].type === "GcodeProgram" && !!gcode[steps[0].id]?.length;
  const breakpoints = only ? null : allBreakpoints;
  const rows = useMemo(() => {
    const out: Row[] = [];
    for (const r of walkSteps(steps)) {
      if (!only) out.push(r);
      for (const line of gcode[r.step.id] ?? []) out.push({ step: r.step, depth: only ? 0 : r.depth + 1, line });
    }
    return out;
  }, [steps, gcode, only]);
  const byId = useMemo(() => new Map(rows.filter(r => !r.line).map(r => [r.step.id, r.step])), [rows]);

  const now = highlight ? gcodeLineOf(highlightId, description) : null;
  const isHit = (r: Row) => !!highlight && (r.line
    ? !!now && r.step.id === now.stepId && r.line.number >= now.from && r.line.number <= now.to
    : r.step.id === highlightId);
  const hitIndex = highlight ? rows.findIndex(isHit) : -1;

  // Scroll the highlighted step into view when it changes.
  const scrollRef = useRef<ScrollView>(null);
  useEffect(() => {
    if (hitIndex >= 0) scrollRef.current?.scrollTo({ y: Math.max(0, hitIndex * ROW - 60), animated: true });
  }, [hitIndex]);
  const [first, setFirst] = useState(0);
  const [inView, setInView] = useState(10);
  const start = Math.max(0, Math.min(first, rows.length - inView) - SPARE), end = Math.min(rows.length, first + inView + SPARE);

  const bpSteps = breakpoints ? breakpoints.list.map(id => byId.get(id)).filter((s): s is ProgramStep => !!s) : [];

  // Stable handlers, so a row only draws again when something about it changes: the page around this
  // list updates several times a second while a program runs.
  const toggle = breakpoints?.toggle;
  const onToggle = useCallback((id: string) => toggle?.(id), [toggle]);

  return (
    <View style={[styles.wrap, fill && { flex: 1 }]}>
      <View style={styles.header}>
        <Text style={styles.sectionLabel}>STEPS</Text>
        <InfoTip text={breakpoints
          ? "The step the robot is on is highlighted. Tap the dot beside a step to pause before it (a breakpoint). Breakpoints are kept on this device and apply the next time you press Run, and straight away while the program runs."
          : only ? "The lines of the G-code. The one the robot is on is highlighted."
          : "The step the robot is on is highlighted. Background programs do not stop at breakpoints."} />
        <View style={{ flex: 1 }} />
        {breakpoints && bpSteps.length > 0 && (
          <Pressable onPress={breakpoints.clear} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear all breakpoints">
            <Text style={styles.clearText}>Clear {bpSteps.length === 1 ? "breakpoint" : `${bpSteps.length} breakpoints`}</Text>
          </Pressable>
        )}
      </View>

      {breakpoints && bpSteps.length > 0 && (
        <View style={styles.bpChips}>
          {bpSteps.map(s => (
            <Pressable
              key={s.id}
              style={styles.bpChip}
              onPress={() => breakpoints.set(s.id, false)}
              accessibilityRole="button"
              accessibilityLabel={`Remove breakpoint at ${stepLabel(s, points)}`}
            >
              <View style={styles.bpDotSmall} />
              <Text style={styles.bpChipText} numberOfLines={1}>{stepLabel(s, points)}</Text>
              <X size={12} color={colors.danger} />
            </Pressable>
          ))}
        </View>
      )}

      <ScrollView
        ref={scrollRef}
        style={fill ? styles.listFill : styles.list}
        nestedScrollEnabled
        showsVerticalScrollIndicator
        scrollEventThrottle={32}
        onScroll={e => { const n = Math.floor(e.nativeEvent.contentOffset.y / ROW / 5) * 5; if (n !== first) setFirst(Math.max(0, n)); }}
        onLayout={e => setInView(Math.ceil(e.nativeEvent.layout.height / ROW) + 5)}
      >
        {rows.length === 0 && <Text style={styles.empty}>This program has no steps.</Text>}
        <View style={{ height: start * ROW }} />
        {rows.slice(start, end).map((r, k) => r.line
          ? <GcodeTraceRow key={`${r.step.id}:${r.line.number}`} row={r.line} depth={r.depth} rail={!!breakpoints} off={r.step.enabled === false}
              hit={isHit(r) ? highlight! : null} />
          : <TraceRow
              key={r.step.id || `row-${start + k}`}
              step={r.step}
              depth={r.depth}
              points={points}
              hit={isHit(r) ? highlight! : null}
              breakpoint={breakpoints ? breakpoints.has(r.step.id) : null}
              onToggle={onToggle}
            />)}
        <View style={{ height: (rows.length - end) * ROW }} />
      </ScrollView>
    </View>
  );
}

const TraceRow = memo(function TraceRow({ step, depth, points, hit, breakpoint, onToggle }: {
  step: ProgramStep;
  depth: number;
  points?: Point[];
  hit: TraceHighlight | null;
  /** Null: no breakpoint rail. */
  breakpoint: boolean | null;
  onToggle: (id: string) => void;
}) {
  const isNote = step.type === "Note";
  const disabled = step.enabled === false;
  const theme = hit ? HIGHLIGHT[hit] : null;
  const label = stepLabel(step, points);
  return (
    <View
      style={[styles.row, theme && { backgroundColor: theme.bg, borderLeftColor: theme.bar }]}
    >
      {breakpoint !== null ? (
        isNote ? <View style={styles.rail} /> : (
          <Pressable
            style={styles.rail}
            onPress={() => onToggle(step.id)}
            hitSlop={{ top: 6, bottom: 6, left: 8, right: 4 }}
            accessibilityRole="button"
            accessibilityLabel={`${breakpoint ? "Remove" : "Add"} breakpoint at ${label}`}
          >
            <View style={[styles.bpDot, breakpoint ? styles.bpDotOn : styles.bpDotOff]} />
          </Pressable>
        )
      ) : <View style={styles.railNarrow} />}
      <View style={{ width: depth * 14 }} />
      {isNote ? (
        <Text style={[styles.note, disabled && styles.disabled]} numberOfLines={1}>{label}</Text>
      ) : (
        <>
          <View style={[styles.icon, { backgroundColor: STEP_THEME[step.type]?.iconBg ?? colors.surfaceMuted }]}>
            <StepIcon type={step.type} size={12} color={STEP_THEME[step.type]?.iconColor ?? colors.textMuted} />
          </View>
          <Text style={[styles.label, !!hit && styles.labelHit, disabled && styles.disabled]} numberOfLines={1}>
            {label}{disabled ? " · disabled" : ""}
          </Text>
        </>
      )}
      {theme && <Text style={[styles.tag, { color: theme.tagColor }]}>{theme.tag}</Text>}
    </View>
  );
});

/** One line of G-code: the line itself, and what it does. */
const GcodeTraceRow = memo(function GcodeTraceRow({ row, depth, rail, off, hit }: {
  row: GcodeRow; depth: number; /** Keep in line with rows that have a breakpoint dot. */ rail: boolean; off: boolean; hit: TraceHighlight | null;
}) {
  const block = blockOf(row);
  const look = GCODE_THEME[block.kind];
  const theme = hit ? HIGHLIGHT[hit] : null;
  const dim = off || row.disabled || row.ended;
  return (
    <View style={[styles.row, theme && { backgroundColor: theme.bg, borderLeftColor: theme.bar }]}>
      <View style={rail ? styles.rail : styles.railNarrow} />
      <View style={{ width: depth * 14 }} />
      <Text style={styles.lineNo}>{row.number}</Text>
      <View style={[styles.icon, { backgroundColor: look.soft }]}><look.icon size={12} color={look.color} /></View>
      {block.kind === "comment"
        ? <Text style={styles.note} numberOfLines={1}>{block.name}</Text>
        : <Text style={[styles.code, !!hit && styles.labelHit, dim && styles.disabled]} numberOfLines={1}>{row.text.trim()}</Text>}
      {theme ? <Text style={[styles.tag, { color: theme.tagColor }]}>{theme.tag}</Text>
        : block.kind !== "comment" && block.kind !== "code" && <Text style={[styles.what, dim && styles.disabled]} numberOfLines={1}>{block.title}</Text>}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  sectionLabel: { fontSize: 10, fontWeight: "700", color: colors.textFaint, letterSpacing: 1 },
  clearText: { fontSize: 12, fontWeight: "700", color: colors.danger },
  bpChips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  bpChip: {
    flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%",
    backgroundColor: colors.dangerSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4,
  },
  bpChipText: { fontSize: 12, fontWeight: "600", color: colors.danger, flexShrink: 1 },
  bpDotSmall: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.danger },
  list: { maxHeight: 320, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  listFill: { flex: 1, minHeight: 200, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  empty: { padding: spacing.md, fontSize: 13, color: colors.textFaint, fontStyle: "italic" },
  row: {
    flexDirection: "row", alignItems: "center", gap: 8,
    height: ROW, paddingRight: 10,
    borderLeftWidth: 3, borderLeftColor: "transparent",
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
  rail: { width: 28, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  railNarrow: { width: 6 },
  bpDot: { width: 11, height: 11, borderRadius: 6 },
  bpDotOn: { backgroundColor: colors.danger },
  bpDotOff: { borderWidth: 1.5, borderColor: colors.borderStrong },
  icon: { width: 22, height: 22, borderRadius: 6, alignItems: "center", justifyContent: "center" },
  label: { flex: 1, fontSize: 13, color: colors.textSecondary },
  labelHit: { fontWeight: "700", color: colors.text },
  lineNo: { minWidth: 22, textAlign: "right", fontSize: 11, color: colors.textFaint, fontVariant: ["tabular-nums"] },
  code: { flex: 1, fontSize: 13, color: colors.text, fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }) },
  what: { flexShrink: 1, fontSize: 11.5, color: colors.textMuted },
  note: { flex: 1, fontSize: 12, fontWeight: "700", color: colors.textMuted, fontStyle: "italic" },
  disabled: { opacity: 0.45 },
  tag: { fontSize: 10, fontWeight: "800", letterSpacing: 0.6 },
});
