import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Dimensions, FlatList, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ArrowLeft, BookOpen, ChevronDown, ChevronUp, ClipboardPaste, Code, Copy, Crosshair, FileCode, FolderOpen, Layers, ListChecks, Move3d, Plus, Power, Scissors, Search,
  Trash2, Wrench, X,
} from "lucide-react-native";
import { ActionButton } from "@/src/components/ui/ActionButton";
import { AnimatedPressable } from "@/src/components/ui/AnimatedPressable";
import { appAlert } from "@/src/components/ui/AppAlert";
import { BottomSheet } from "@/src/components/ui/BottomSheet";
import { EditorModeToggle, EditorToolbar, ToolbarButton, useUndoShortcuts } from "@/src/components/ui/builder/EditorToolbar";
import { MetaRow, ProgramMetaCard } from "@/src/components/ui/builder/ProgramMetaCard";
import { styles } from "@/src/components/ui/builder/screenStyles";
import { InsertDivider } from "@/src/components/ui/builder/StepRow";
import { useDocumentHistory } from "@/src/components/ui/builder/useDocumentHistory";
import { ProblemsPill, ValidationPanel } from "@/src/components/ui/builder/ValidationPanel";
import { gcodeAxisName, GcodeAxisSheet, useGcodeAxes } from "@/src/components/ui/gcode/GcodeAxisSheet";
import { GcodeBlockPicker } from "@/src/components/ui/gcode/GcodeBlockPicker";
import type { GcodeBlockType } from "@/src/components/ui/gcode/gcodeBlockTypes";
import { type GcodeLineEdit, GcodeLineModal } from "@/src/components/ui/gcode/GcodeLineModal";
import { CODE_LINE_HEIGHT, GcodeLineRow, type GcodeRowActions } from "@/src/components/ui/gcode/GcodeLineRow";
import { GcodePath3D } from "@/src/components/ui/gcode/GcodePath3D";
import { GcodePreview } from "@/src/components/ui/gcode/GcodePreview";
import { GcodeTextView } from "@/src/components/ui/gcode/GcodeTextView";
import { GcodeZeroModal, useGcodeZeroChoices } from "@/src/components/ui/gcode/GcodeZeroPicker";
import { useGcodeCheck } from "@/src/components/ui/gcode/useGcodeCheck";
import { accents, colors, InfoTip, PageHeader, spacing } from "@/src/components/ui/kit";
import { NotConnectedOverlay } from "@/src/components/ui/NotConnectedOverlay";
import { useIsWide, usePaneLayout, wide } from "@/src/components/ui/responsive";
import { useDragReorder } from "@/src/components/ui/useDragReorder";
import { openManual } from "@/src/docs/navigation";
import type { BuiltProgram, EditorMode, GcodeAxisFields, GcodeZeroFields, TextProblem, ValidationProblem } from "@/src/models/robotModels";
import { useBuiltPrograms, useBuiltProgramsLoaded, useConnected } from "@/src/providers/RobotProvider";
import {
  blockOf, type GcodeLine, type GcodeRow, insertLines, linesOf, moveLine, rowsOf, START_STATE, stateAfter, parseLine, textOf, toggleLine,
} from "@/src/services/gcodeBlocks";
import { editorView, setEditorView } from "@/src/services/editorView";
import { gcodeSummary, isGcodeProgram, monitorProgramHref, newGcodeFileName, takeGcodeDraft } from "@/src/services/gcodeProgram";
import { robotClient } from "@/src/services/RobotConnectService";
import { pickSrsFile } from "@/src/services/srsFile";

/** Past this the code is not shown for editing (it would crawl); it still runs and previews. */
const MAX_EDITABLE = 400_000;
const STARTER = "G21\nG90\n";
const PAGE_PAD = spacing.lg;
const PROGRAMS = "/(tabs)/program/robot-programs";
/** A saved program's editor sits under its monitor page; a new one is still under the list. */
const editorCrumbs = (savedName: string | undefined, isWide: boolean) => [
  { label: "Program", href: "/program" }, { label: "Programs", href: PROGRAMS },
  ...(savedName ? [{ label: isWide ? savedName : "Monitor", href: monitorProgramHref(savedName) }] : []),
  { label: "G-code Builder" },
];

type Loaded = { program: BuiltProgram | null; text: string; fileName: string | null };

/** Everything undo covers. `big` holds a file too large to edit, in place of its lines. */
type Doc = { name: string; description: string; zero: GcodeZeroFields; axis: GcodeAxisFields; lines: GcodeLine[]; big: string | null };

const codeOf = (text: string, prev?: GcodeLine[]): Pick<Doc, "lines" | "big"> =>
  text.length > MAX_EDITABLE ? { lines: [], big: text } : { lines: linesOf(text, prev), big: null };

/**
 * Edits a G-code program on one page laid out like the program builder: its name, zero and A axis, the path
 * it draws, and the code as blocks (one per line) or text. Opened for a new program (perhaps with a
 * file already picked on the Programs page), or with ?name= to edit one.
 */
export default function GcodeEditorScreen() {
  const { name } = useLocalSearchParams<{ name?: string }>();
  const isWide = useIsWide();
  const connected = useConnected();
  const programs = useBuiltPrograms();
  const programsLoaded = useBuiltProgramsLoaded();
  const [loaded, setLoaded] = useState<Loaded | null>(() => {
    if (name) return null;
    const draft = takeGcodeDraft();
    return { program: null, text: draft?.text ?? STARTER, fileName: draft?.fileName ?? null };
  });
  const [failure, setFailure] = useState<string | null>(null);

  // Editing: fetch the program's file once (later changes to the list must not reset the page).
  const program = name ? programs.find(p => p.name === name) ?? null : null;
  const file = program?.steps[0]?.gcodeFile;
  const wanted = !!name && !loaded && connected && programsLoaded;
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    const text = !program || !isGcodeProgram(program) ? Promise.reject(new Error(`"${name}" is not a G-code program on this robot.`))
      : file ? robotClient.getGcodeFile(file)
      : Promise.resolve(program.steps[0].gcodeText ?? "");
    text
      .then(t => { if (live) setLoaded({ program, text: t, fileName: null }); })
      .catch(e => { if (live) setFailure(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, file]);

  if (loaded) return <Editor loaded={loaded} />;
  return (
    <View style={styles.container}>
      <PageHeader title={name ?? ""} subtitle="G-code program"
        crumbs={name ? editorCrumbs(name, isWide) : undefined} backTo={name ? monitorProgramHref(name) : PROGRAMS} />
      <NotConnectedOverlay />
      <View style={s.center}>
        {failure ? <Text style={s.failure}>{failure}</Text> : <ActivityIndicator size="large" color={colors.accent} />}
      </View>
    </View>
  );
}

function Editor({ loaded }: { loaded: Loaded }) {
  const { program } = loaded;
  const step = program?.steps[0];
  const programs = useBuiltPrograms();
  const pane = usePaneLayout();
  const isWide = pane !== "single";
  const insets = useSafeAreaInsets();

  const history = useDocumentHistory<Doc>(() => ({
    name: program?.name ?? loaded.fileName?.replace(/\.[^.]+$/, "") ?? "",
    description: program?.description ?? "",
    zero: step ? { gcodeZero: step.gcodeZero, localId: step.localId, localName: step.localName } : { gcodeZero: "robot" },
    axis: { gcodeAxis: step?.gcodeAxis, auxDeviceId: step?.auxDeviceId, auxAxisIndex: step?.auxAxisIndex },
    ...codeOf(loaded.text),
  }));
  const { doc, commit } = history;
  // A picked file counts as a change: nothing of it is on the robot yet.
  const [saved, setSaved] = useState<Doc | null>(loaded.fileName ? null : doc);
  const dirty = !saved || (Object.keys(doc) as (keyof Doc)[]).some(k => doc[k] !== saved[k]);
  const set = (fields: Partial<Doc>, coalesceKey?: string) => commit(d => ({ ...d, ...fields }), coalesceKey ? { coalesceKey } : undefined);
  const editLines = (change: (lines: GcodeLine[]) => GcodeLine[]) =>
    commit(d => { const lines = change(d.lines); return lines === d.lines ? d : { ...d, lines }; });

  const [mode, setMode] = useState<EditorMode>(() => editorView() ?? "blocks");
  const [textLine, setTextLine] = useState<number | undefined>();
  const [image, setImage] = useState<string | null>(null);
  const [zeroOpen, setZeroOpen] = useState(false);
  const zero = useGcodeZeroChoices(doc.zero).selected;
  const [axisOpen, setAxisOpen] = useState(false);
  const axes = useGcodeAxes();
  const axis = gcodeAxisName(doc.axis, axes);

  const text = useMemo(() => doc.big ?? textOf(doc.lines), [doc.big, doc.lines]);
  const blocks = mode === "blocks" && doc.big === null;
  const rows = useMemo(() => (blocks ? rowsOf(doc.lines) : []), [blocks, doc.lines]);
  const lineCount = doc.big === null ? rows.length || doc.lines.filter(l => l.text.trim()).length : null;

  // ── What the controller says about it ─────────────────────────────────────

  const checkFields = useMemo(() => ({ ...doc.zero, ...doc.axis }), [doc.zero, doc.axis]);
  const { check, checking, failure } = useGcodeCheck({ text }, checkFields, true);
  const problem = useMemo(() => {
    const message = check?.error?.replace(/^Line \d+: /, "");
    const line = check?.line || 1;
    return message ? { line, message, id: doc.lines[line - 1]?.id ?? "" } : null;
    // The lines as they were when this answer came, so the mark stays on its line while typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [check]);
  const problems = useMemo<ValidationProblem[]>(() => problem
    ? [{ stepId: problem.id, stepPath: `Line ${problem.line}`, severity: "error", code: "", message: problem.message }] : [], [problem]);
  const textProblems = useMemo<TextProblem[]>(() => problem
    ? [{ line: problem.line, col: 1, endLine: problem.line, endCol: 0, severity: "error", code: "", message: problem.message, source: "parse" }] : [], [problem]);
  const [problemsOpen, setProblemsOpen] = useState(false);

  // ── Selecting, copying, dragging ──────────────────────────────────────────

  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const selectMode = selected !== null;
  const exitSelect = () => setSelected(null);
  const [clipboard, setClipboard] = useState<string[]>([]);
  const [menu, setMenu] = useState<GcodeRow | null>(null);
  const [insertAt, setInsertAt] = useState<{ after: string | null | undefined } | null>(null);
  const [edit, setEdit] = useState<(GcodeLineEdit & { id?: string; after?: string | null }) | null>(null);

  // Where every row is, so the list can go straight to one it has not drawn yet (Find in a long
  // file). A row is one height plus a bit per detail line; both are taken from the rows on screen.
  const [size, setSize] = useState({ header: 0, row: 105, detail: 16 });
  const details = useMemo(() => rows.map(r => blockOf(r).details.length + (r.ended ? 1 : 0)), [rows]);
  const heights = useMemo(() => rows.map((r, i) => size.row + details[i] * size.detail - (blockOf(r).code ? 0 : CODE_LINE_HEIGHT)), [rows, details, size]);
  const offsets = useMemo(() => {
    const out = [PAGE_PAD + size.header];
    for (const h of heights) out.push(out[out.length - 1] + h);
    return out;
  }, [heights, size.header]);
  function measured(id: string, height: number) {
    const i = rows.findIndex(r => r.id === id);
    if (i < 0 || i === rows.length - 1 || problem?.id === id || details[i] > 1) return;
    const block = blockOf(rows[i]);
    if (block.kind === "comment") return; // can be several lines tall
    if (!block.code) height += CODE_LINE_HEIGHT;
    setSize(s => {
      const next = details[i] === 0 ? { ...s, row: height } : { ...s, detail: height - s.row };
      return Math.abs(next.row - s.row) > 0.5 || Math.abs(next.detail - s.detail) > 0.5 ? next : s;
    });
  }

  const listRef = useRef<FlatList<GcodeRow>>(null);
  const scrollY = useRef(0);
  const drag = useDragReorder(rows, (next, id) => {
    const k = next.findIndex(r => r.id === id);
    editLines(ls => moveLine(ls, id, k > 0 ? next[k - 1].id : null));
  });
  const dragging = useRef<{ dy: number; from: number; timer: ReturnType<typeof setInterval> | null } | null>(null);
  const stopScroll = () => { const d = dragging.current; if (d?.timer) { clearInterval(d.timer); d.timer = null; } };
  useEffect(() => stopScroll, []);

  const paste = (after: string | null | undefined) => editLines(ls => insertLines(ls, after, clipboard));
  const remove = (ids: ReadonlySet<string>) => editLines(ls => ls.filter(l => !ids.has(l.id)));
  const toggle = (ids: ReadonlySet<string>, off: boolean) => {
    const wrong = new Set(rows.filter(r => ids.has(r.id) && r.disabled !== off).map(r => r.id));
    editLines(ls => ls.map(l => (wrong.has(l.id) ? { ...l, text: toggleLine(l.text) } : l)));
  };
  const openRow = (r: GcodeRow) => setEdit({ id: r.id, text: r.text, before: r.before, isNew: false, problem: problem?.id === r.id ? problem.message : undefined });

  const handlers: GcodeRowActions = {
    edit: openRow,
    copy: r => setClipboard([r.text]),
    more: setMenu,
    toggle: r => toggle(new Set([r.id]), !r.disabled),
    select: id => setSelected(prev => { const n = new Set(prev); if (!n.delete(id)) n.add(id); return n; }),
    startSelect: id => setSelected(prev => prev ?? new Set([id])),
    remove: r => appAlert("Delete Step", `Remove "${blockOf(r).name || blockOf(r).title}"?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => remove(new Set([r.id])) },
    ]),
    insertAfter: id => setInsertAt({ after: id }),
    pasteAfter: paste,
    layout: (id, e) => { drag.onRowLayout(id)(e); measured(id, e.nativeEvent.layout.height); },
    onStart: id => { dragging.current = { dy: 0, from: scrollY.current, timer: null }; drag.handle.onStart(id); },
    onMove: (id, dy, absY) => {
      const d = dragging.current;
      if (!d) return;
      d.dy = dy;
      const follow = () => drag.handle.onMove(id, d.dy + scrollY.current - d.from);
      follow();
      const ZONE = 110, dir = absY < ZONE ? -1 : absY > Dimensions.get("window").height - ZONE ? 1 : 0;
      stopScroll();
      if (dir) d.timer = setInterval(() => {
        listRef.current?.scrollToOffset({ offset: Math.max(0, scrollY.current + dir * 8), animated: false });
        follow();
      }, 16);
    },
    onEnd: id => { stopScroll(); drag.handle.onEnd(id); dragging.current = null; },
  };
  const latest = useRef(handlers);
  useEffect(() => { latest.current = handlers; });
  const [actions] = useState<GcodeRowActions>(() => ({
    edit: r => latest.current.edit(r), copy: r => latest.current.copy(r), more: r => latest.current.more(r), toggle: r => latest.current.toggle(r), remove: r => latest.current.remove(r),
    select: id => latest.current.select(id), startSelect: id => latest.current.startSelect(id),
    insertAfter: id => latest.current.insertAfter(id), pasteAfter: id => latest.current.pasteAfter(id), layout: (id, e) => latest.current.layout(id, e),
    onStart: id => latest.current.onStart(id), onMove: (id, dy, y) => latest.current.onMove(id, dy, y), onEnd: id => latest.current.onEnd(id),
  }));

  function addBlock(b: GcodeBlockType, after: string | null | undefined) {
    if (b.ready) { editLines(ls => insertLines(ls, after, [b.code])); return; }
    // The new line starts in whatever the lines above it left switched on.
    const above = after === null ? undefined : after ? rows.find(r => r.id === after) : rows[rows.length - 1];
    setEdit({ text: b.code, before: above ? stateAfter(above.before, parseLine(above.text)) : START_STATE, isNew: true, after });
  }

  function saveEdit(line: string) {
    if (!edit) return;
    editLines(ls => (edit.id ? ls.map(l => (l.id === edit.id && l.text !== line ? { ...l, text: line } : l)) : insertLines(ls, edit.after, [line])));
  }

  // ── Find ──────────────────────────────────────────────────────────────────

  const [query, setQuery] = useState<string | null>(null);
  const [hit, setHit] = useState(0);
  const hits = useMemo(() => {
    const q = query?.trim().toLowerCase();
    if (!q) return [];
    return rows.flatMap((r, i) => {
      const b = blockOf(r);
      return `${r.text}\n${b.title}\n${b.name}`.toLowerCase().includes(q) ? [i] : [];
    });
  }, [query, rows]);
  const hitRows = useMemo(() => new Set(hits.map(i => rows[i].id)), [hits, rows]);
  function goTo(n: number) {
    if (!hits.length) return;
    const k = ((n % hits.length) + hits.length) % hits.length;
    setHit(k);
    listRef.current?.scrollToIndex({ index: hits[k], viewPosition: 0.3, animated: false });
  }

  // ── Files, saving, leaving ────────────────────────────────────────────────

  async function openFile() {
    try {
      const picked = await pickSrsFile();
      if (!picked) return;
      exitSelect();
      commit(d => ({ ...d, ...codeOf(picked.text), name: d.name.trim() ? d.name : picked.fileName.replace(/\.[^.]+$/, "") }));
    } catch (e) {
      appAlert("Couldn't open the file", e instanceof Error ? e.message : String(e));
    }
  }

  const [saving, setSaving] = useState(false);
  const name = doc.name.trim();
  async function save(): Promise<boolean> {
    if (!name) { appAlert("Name required", "Please give the program a name."); return false; }
    if (programs.some(p => p.name.toLowerCase() === name.toLowerCase() && p.id !== program?.id)) {
      appAlert("Name in use", `There is already a program called "${name}".`);
      return false;
    }
    if (saving) return false;
    setSaving(true);
    try {
      const gcodeFile = step?.gcodeFile || await newGcodeFileName(name);
      await robotClient.uploadGcodeFile(gcodeFile, text);
      await robotClient.saveBuiltProgram({
        ...(program ?? { variables: [] }),
        name,
        description: doc.description.trim(),
        steps: [{ ...step, id: step?.id ?? newId(), type: "GcodeProgram", gcodeFile, gcodeText: undefined, ...doc.zero, ...doc.axis }],
        editorMode: "gcode",
      } as BuiltProgram);
      if (image) await robotClient.saveProgramImage(name, image).catch(() => {});
      setSaved(doc);
      robotClient.getBuiltPrograms().catch(() => {});
      return true;
    } catch (e) {
      appAlert("Save failed", e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setSaving(false);
    }
  }

  // As in the program builder: saving and going back both land on the program's monitor page
  // (under the name it was just saved with). A new program that was never saved has only the list.
  const parentHref = (savedAs = program?.name) => savedAs ? monitorProgramHref(savedAs) : PROGRAMS;
  async function handleSave() {
    if (await save()) router.dismissTo(parentHref(name) as never);
  }

  /** Runs `go` once unsaved changes are dealt with; `savedAs` is the name when it saved them. */
  function leave(go: (savedAs?: string) => void) {
    if (!dirty) { go(); return; }
    appAlert("Unsaved Changes", "You have unsaved changes. Exit without saving?", [
      { text: "Save & Exit", onPress: async () => { if (await save()) go(name); } },
      { text: "Discard", style: "destructive", onPress: () => go() },
      { text: "Cancel", style: "cancel" },
    ]);
  }
  const back = () => { if (selectMode) exitSelect(); else leave(savedAs => router.dismissTo(parentHref(savedAs) as never)); };
  const backRef = useRef(back);
  useEffect(() => { backRef.current = back; });
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { backRef.current(); return true; });
    return () => sub.remove();
  }, []));

  function addOtherSteps() {
    appAlert("Add other steps?", "The program opens in the program builder with the G-code as one step, so you can add steps before and after it. Once saved there, it is edited in the builder from then on.", [
      { text: "Cancel", style: "cancel" },
      { text: "Open", onPress: () => leave(savedAs => router.replace(`/program/builder?name=${encodeURIComponent(savedAs ?? program!.name)}`)) },
    ]);
  }

  const undo = () => { exitSelect(); history.undo(); };
  const redo = () => { exitSelect(); history.redo(); };
  useUndoShortcuts({ enabled: !edit && !insertAt && !menu && !zeroOpen && !axisOpen && !problemsOpen, onUndo: undo, onRedo: redo });

  function changeMode(m: EditorMode, atLine?: number) {
    exitSelect(); setQuery(null); setTextLine(atLine); setMode(m);
    if (atLine === undefined) setEditorView(m); // "Show in text" is a look at one line, not a change of habit
  }

  // ── The page ──────────────────────────────────────────────────────────────

  const meta = (
    <ProgramMetaCard name={doc.name} onName={v => set({ name: v }, "name")} namePlaceholder="Program name…"
      description={doc.description} onDescription={v => set({ description: v }, "description")} image={image} onImage={setImage}>
      <MetaRow icon={Crosshair} label="Zero" value={zero.title} valueTone={zero.missing ? "danger" : "accent"} onPress={() => setZeroOpen(true)} />
      {axes.robot && <MetaRow icon={Move3d} label="A Axis" value={axis.name} valueTone={axis.missing ? "danger" : "accent"} onPress={() => { axes.refresh(); setAxisOpen(true); }} />}
      <MetaRow icon={FolderOpen} label="Load from a file" onPress={openFile} />
      {program && <MetaRow icon={Layers} label="Add other steps" onPress={addOtherSteps} />}
    </ProgramMetaCard>
  );

  const drawn = !!check && (check.cutPaths.length > 0 || check.rapidPaths.length > 0);
  const path = (drawn || !!check?.notes.length || !!failure) && (
    <>
      <View style={styles.sectionLabelRow}>
        <Text style={styles.sectionLabel}>PATH</Text>
        <View style={{ flex: 1 }} />
        <InfoTip text="The path as the robot will run it. Solid lines are cutting moves, dashed lines are rapid moves, and the arrows are X0 Y0 Z0. Play simulates the run; the real robot does not move. Robot and Workcell hide what is in the way." />
      </View>
      <View style={[styles.variablesCard, s.path, checking && { opacity: 0.6 }]}>
        {drawn && (check.path
          ? <GcodePath3D path={check.path} axisUnit={check.axisUnit} height={isWide ? 340 : 300} lineText={n => doc.lines[n - 1]?.text.trim() ?? ""} />
          : <GcodePreview check={check} height={isWide ? 240 : 200} />)}
        {!!check && check.moves > 0 && <Text style={s.summary}>{gcodeSummary(check)}</Text>}
        {check?.notes.map(n => <Text key={n} style={s.note}>{n}</Text>)}
        {!!failure && <Text style={s.note}>{failure}</Text>}
      </View>
    </>
  );

  const codeHeader = (
    <View style={styles.sectionLabelRow}>
      <Text style={styles.sectionLabel}>STEPS</Text>
      {lineCount !== null && <Text style={styles.sectionCount}>{lineCount.toLocaleString()}</Text>}
      <View style={{ flex: 1 }} />
      {doc.big === null && <EditorModeToggle value={mode} onChange={m => changeMode(m)} />}
      <InfoTip text="Each step is one line of the G-code, shown under its name. Tap a step to change it, drag it by its bar to move it, and long-press to select several. Switch to Text to type or paste G-code; Step adds a line there at the cursor." />
    </View>
  );

  const searchBar = query !== null && (
    <View style={styles.searchBar}>
      <Search size={15} color={colors.textMuted} />
      <TextInput style={styles.searchInput} value={query} onChangeText={t => { setQuery(t); setHit(0); }} autoFocus autoCapitalize="none"
        placeholder="Find steps by name or code" placeholderTextColor={colors.textFaint} returnKeyType="search"
        onSubmitEditing={() => goTo(hit)} aria-label="Find steps" />
      {query.trim() !== "" && <Text style={styles.searchCount}>{hits.length ? `${hit + 1} of ${hits.length}` : "none"}</Text>}
      {([[-1, ChevronUp, "Previous match"], [1, ChevronDown, "Next match"]] as const).map(([d, Icon, label]) => (
        <TouchableOpacity key={label} onPress={() => goTo(hit + d)} disabled={!hits.length} hitSlop={6} accessibilityRole="button" accessibilityLabel={label}>
          <Icon size={17} color={hits.length ? colors.textSecondary : colors.borderStrong} />
        </TouchableOpacity>
      ))}
      <TouchableOpacity onPress={() => setQuery(null)} hitSlop={6} accessibilityRole="button" accessibilityLabel="Close search">
        <X size={16} color={colors.textFaint} />
      </TouchableOpacity>
    </View>
  );

  const header = (
    <View style={{ gap: spacing.md }} onLayout={e => { const h = e.nativeEvent.layout.height; setSize(s => (Math.abs(s.header - h) > 0.5 ? { ...s, header: h } : s)); }}>
      {!isWide && meta}
      {!isWide && path}
      {codeHeader}
      {doc.big !== null ? (
        <View style={styles.emptySteps}>
          <FileCode size={32} color={colors.borderStrong} />
          <Text style={styles.emptyStepsHint}>
            This file is {(doc.big.length / 1e6).toFixed(1)} MB, too large to edit here. It runs as it is; change it in the program that made it and load it again.
          </Text>
        </View>
      ) : !blocks ? (
        <GcodeTextView value={text} problems={textProblems} openAtLine={textLine} axisUnit={check?.axisUnit}
          onChange={t => commit(d => { const lines = linesOf(t, d.lines); return lines === d.lines ? d : { ...d, lines }; }, { coalesceKey: "text" })} />
      ) : rows.length === 0 ? (
        <View style={styles.emptySteps}>
          <Code size={32} color={colors.borderStrong} />
          <Text style={styles.emptyStepsText}>No steps yet</Text>
          <Text style={styles.emptyStepsHint}>Add a step, load a file, or switch to Text to paste G-code.</Text>
        </View>
      ) : (
        <InsertDivider onPress={() => setInsertAt({ after: null })} onPaste={clipboard.length ? () => paste(null) : undefined} disabled={drag.dragging} />
      )}
    </View>
  );

  const footer = blocks ? (
    <View style={[styles.addRow, { marginTop: spacing.md }]}>
      <AnimatedPressable style={styles.addCard} onPress={() => setInsertAt({ after: undefined })}>
        <Plus size={16} color={colors.accent} />
        <Text style={styles.addCardText}>Add Step</Text>
      </AnimatedPressable>
      {clipboard.length > 0 && (
        <AnimatedPressable style={styles.pasteCard} onPress={() => paste(undefined)}>
          <ClipboardPaste size={16} color={accents.purple} />
          <Text style={styles.pasteCardText}>{clipboard.length > 1 ? `Paste ${clipboard.length}` : "Paste"}</Text>
        </AnimatedPressable>
      )}
    </View>
  ) : null;

  const list = (
    <FlatList
      ref={listRef}
      style={{ flex: 1 }}
      data={rows}
      keyExtractor={r => r.id}
      renderItem={({ item, index }) => (
        <GcodeLineRow row={item} actions={actions} problem={problem?.id === item.id ? problem.message : undefined}
          selectMode={selectMode} selected={!!selected?.has(item.id)} dragged={drag.isDragged(item.id)} dropAt={drag.dropAt(item.id, index)}
          dragging={drag.dragging} canPaste={clipboard.length > 0} isLast={index === rows.length - 1} searchHit={hitRows.has(item.id)} compact={pane === "split"} />
      )}
      ListHeaderComponent={header}
      ListFooterComponent={footer}
      // The rows bring their own spacing (the insert dividers), so no gap here.
      contentContainerStyle={[s.list, isWide && styles.wideStepsContent]}
      initialNumToRender={12}
      windowSize={9}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      scrollEnabled={!drag.dragging}
      onScroll={e => { scrollY.current = e.nativeEvent.contentOffset.y; }}
      scrollEventThrottle={16}
      getItemLayout={(_, index) => ({ index, offset: offsets[index] ?? 0, length: heights[index] ?? size.row })}
    />
  );

  const tools = (
    <EditorToolbar variant="footer" canUndo={history.canUndo} canRedo={history.canRedo} onUndo={undo} onRedo={redo}>
      <ProblemsPill errorCount={problems.length} warningCount={0} onPress={() => setProblemsOpen(true)} compact />
      {blocks && (
        <ToolbarButton label="Find" onPress={() => setQuery(q => (q === null ? "" : null))}>
          <Search size={16} color={query !== null ? colors.accent : colors.textSecondary} />
        </ToolbarButton>
      )}
      <ToolbarButton label="Manual" onPress={() => openManual({ kind: "contents", manual: "gcode" })}><BookOpen size={16} color={colors.textSecondary} /></ToolbarButton>
    </EditorToolbar>
  );

  const picked = selected ?? new Set<string>();
  const pickedRows = rows.filter(r => picked.has(r.id));
  const allOff = pickedRows.length > 0 && pickedRows.every(r => r.disabled);
  const copyPicked = () => setClipboard(pickedRows.map(r => r.text));
  // On a wide screen the trail already names a saved program.
  const subtitle = [!(isWide && program) && (name || "Untitled"), lineCount !== null && `${lineCount.toLocaleString()} ${lineCount === 1 ? "step" : "steps"}`, dirty && "unsaved changes"]
    .filter(Boolean).join(" · ");

  return (
    <View style={styles.container}>
      <NotConnectedOverlay />
      <PageHeader title="G-code Builder" subtitle={subtitle}
        crumbs={editorCrumbs(program?.name, isWide)} onBack={back}
        onNavigate={href => leave(savedAs => {
          if (program && href === monitorProgramHref(program.name)) router.dismissTo(parentHref(savedAs) as never);
          else router.navigate(href as never);
        })} />
      {!isWide && searchBar && <View style={styles.searchWrap}>{searchBar}</View>}

      {selectMode && (
        <View style={styles.selectBar}>
          <TouchableOpacity onPress={exitSelect} hitSlop={10} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Stop selecting">
            <X size={20} color={colors.textSecondary} />
          </TouchableOpacity>
          <Text style={styles.selectCount}>{picked.size} selected</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.selectActions} contentContainerStyle={styles.selectActionsContent}>
            {([
              ["Copy", Copy, () => { copyPicked(); exitSelect(); }],
              ["Cut", Scissors, () => { copyPicked(); remove(picked); exitSelect(); }],
              [allOff ? "Enable" : "Disable", Power, () => { toggle(new Set(pickedRows.filter(r => blockOf(r).kind !== "comment").map(r => r.id)), !allOff); exitSelect(); }],
              ["Delete", Trash2, () => { remove(picked); exitSelect(); }],
            ] as const).map(([label, Icon, onPress]) => (
              <TouchableOpacity key={label} style={[styles.selectAction, !picked.size && styles.selectActionDisabled]} onPress={onPress} disabled={!picked.size} activeOpacity={0.7}>
                <Icon size={16} color={label === "Delete" ? colors.danger : colors.accent} />
                <Text style={[styles.selectActionText, label === "Delete" && { color: colors.danger }]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {isWide ? (
        <>
          <View style={styles.wideRow}>
            <ScrollView style={[styles.widePaneLeft, pane === "split" && wide.paneSplit]} contentContainerStyle={styles.widePaneLeftContent}
              showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {meta}
              {path}
            </ScrollView>
            <View style={styles.widePaneRight}>
              {searchBar && <View style={styles.searchWrap}>{searchBar}</View>}
              {list}
            </View>
          </View>
          <View style={[styles.wideFooterBar, { paddingBottom: 12 + insets.bottom }]}>
            {tools}
            <View style={{ flex: 1 }} />
            <ActionButton label="Exit" icon={<ArrowLeft size={14} color={colors.textSecondary} />} style={styles.headerExitBtn} textStyle={styles.headerExitText} onPress={back} />
            <ActionButton label="Save" icon={<Wrench size={14} color={colors.onAccent} />} loading={saving} style={styles.headerSaveBtn}
              textStyle={styles.headerSaveText} spinnerColor={colors.onAccent} onPress={handleSave} />
          </View>
        </>
      ) : (
        <>
          {list}
          <View style={[styles.bottomBar, { paddingBottom: 14 + insets.bottom }]}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.footerTools} contentContainerStyle={styles.footerToolsContent}
              keyboardShouldPersistTaps="handled">{tools}</ScrollView>
            <ActionButton label="Save" icon={<Wrench size={16} color={colors.accent} />} loading={saving} style={styles.saveBtn}
              textStyle={styles.saveBtnText} spinnerColor={colors.accent} onPress={handleSave} />
          </View>
        </>
      )}

      <GcodeZeroModal visible={zeroOpen} value={doc.zero} onChange={v => set({ zero: v })} onClose={() => setZeroOpen(false)} />
      <GcodeAxisSheet visible={axisOpen} value={doc.axis} axes={axes} onChoose={v => set({ axis: v })} onClose={() => setAxisOpen(false)} />
      <GcodeBlockPicker visible={insertAt !== null} onClose={() => setInsertAt(null)} onPick={b => addBlock(b, insertAt?.after)} />
      {edit && <GcodeLineModal key={edit.id ?? `new-${edit.text}`} edit={edit} axisUnit={check?.axisUnit} onSave={saveEdit} onClose={() => setEdit(null)} />}
      <ValidationPanel visible={problemsOpen} problems={problems} onClose={() => setProblemsOpen(false)}
        onSelect={p => {
          setProblemsOpen(false);
          const r = rowsOf(doc.lines).find(x => x.id === p.stepId);
          // Let the sheet finish closing first: iOS will not present a modal while another dismisses.
          if (r) setTimeout(() => openRow(r), 300);
        }} />
      <BottomSheet visible={menu !== null} onClose={() => setMenu(null)} title={menu ? blockOf(menu).title : ""}>
        {menu && ([
          ["Show in text", "Open the text view at this line", Code, () => changeMode("text", menu.number)],
          ["Copy step", "Then paste it between any two steps", Copy, () => actions.copy(menu)],
          ...(blockOf(menu).kind !== "comment"
            ? [[menu.disabled ? "Enable step" : "Disable step", menu.disabled ? "Run it again" : "Skip it when the program runs", Power, () => actions.toggle(menu)] as const] : []),
          ["Select steps", "Then tap others to copy, cut or disable them together", ListChecks, () => setSelected(new Set([menu.id]))],
        ] as const).map(([label, sub, Icon, onPress]) => (
          <TouchableOpacity key={label} style={styles.menuRow} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={label}
            onPress={() => { setMenu(null); onPress(); }}>
            <Icon size={17} color={colors.textSecondary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.menuLabel}>{label}</Text>
              <Text style={styles.menuSub}>{sub}</Text>
            </View>
          </TouchableOpacity>
        ))}
      </BottomSheet>
    </View>
  );
}

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

const s = StyleSheet.create({
  center:  { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl },
  failure: { fontSize: 14, color: colors.danger, textAlign: "center" },
  list:    { padding: PAGE_PAD, paddingBottom: spacing.xxl },
  path:    { paddingHorizontal: spacing.md, paddingVertical: spacing.md, gap: spacing.sm },
  summary: { fontSize: 13, fontWeight: "600", color: colors.textSecondary },
  note:    { fontSize: 12, lineHeight: 17, color: colors.textMuted },
});
