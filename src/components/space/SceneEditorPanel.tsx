import { Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Eye, EyeOff, Layers, Minus, Package, Plus, Puzzle, RotateCcw, Save, Trash2 } from "lucide-react-native";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import type { Cell3DObjectSel } from "@/src/components/ui/cell3d/bridge";
import type { Cell3DOverride } from "@/src/components/ui/cell3d/cell3dViewTypes";
import type { CellFixture, CellTool, CellTransform, RGB } from "@/src/components/ui/cell3d/cellTypes";
import {
  auxField, buildModel, JOINT4_FIELD, modelOf, newModel, PART_MODELS, platformOf, PROP_MODELS, SCENE_MODELS,
  type SceneModel, type SceneModelType, type TurnDrive, turnDriveOf, withModel,
} from "@/src/components/ui/cell3d/sceneModels";
import { BottomSheet } from "@/src/components/ui/BottomSheet";
import { ActionButton } from "@/src/components/ui/ActionButton";
import { DeleteIconButton } from "@/src/components/ui/DeleteIconButton";
import { Button, Card, colors, IconTile, InfoTip, Input, radii, SegmentedControl, shadows, spacing, StatusPill, type as typo } from "@/src/components/ui/kit";
import { useConnected, useRobotStatusValue } from "@/src/providers/RobotProvider";
import { robotClient } from "@/src/services/RobotConnectService";

/**
 * The scene-editor controls for the live 3D viewer's cell package, structured like the program editor:
 * a **Cell Package** is the grouping entity. The top level lists packages (create / pick / delete);
 * drilling into one shows its props and parts, which you place without re-uploading any model. The
 * working copy is reported through `onOverrideChange` so the host's shared Cell3DView previews edits
 * live; Save persists them (WS `UpdateCell`). Rendered as a collapsible panel beside (wide) or beneath
 * (narrow) the 3D view — see space/view-3d.
 */

type Pkg = { id: string; name: string; active: boolean; tools: number; fixtures: number };

const POS_STEP = 5;   // mm per tap
const ROT_STEP = 15;  // ° per tap

const num = (v: number | undefined | null) => (typeof v === "number" && isFinite(v) ? v : 0);
const round1 = (v: number) => Math.round(v * 10) / 10;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const workKey = (t: CellTool[], f: CellFixture[], p: CellFixture[]) => JSON.stringify({ t, f, p });

const PROP_COLOR: RGB = [150, 155, 162], PART_COLOR: RGB = [120, 160, 220];
// A fresh prop / part the user then sizes and positions. Built from shapes, so no mesh file is
// needed and it round-trips through UpdateCell, which rejects new meshes.
function newItem(id: string, type: SceneModelType, color: RGB): CellFixture {
  const model = newModel(type);
  return { id, name: SCENE_MODELS[type].label, model, ...buildModel(model, color), transform: { x: 0, y: -300, z: 0 } };
}

/** What can turn a rotary table: joint 4 when it is an axis of its own, and the rotary aux axes. */
function useTurnAxes(connected: boolean): { field: string; label: string }[] {
  const joint4 = useRobotStatusValue(s => !!s.joint4Separate);
  const [axes, setAxes] = useState("[]"); // as JSON: the state arrives with every step an axis takes
  useEffect(() => robotClient.onAuxAxis(list => setAxes(JSON.stringify(list.flatMap(d => d.axes.filter(a => a.axisType === "Rotary")
    .map(a => ({ field: auxField(d.deviceId, a.axisIndex), label: a.name || `${d.deviceName} axis ${a.axisIndex}` })))))), []);
  useEffect(() => { if (connected) robotClient.getAuxState().catch(() => {}); }, [connected]);
  return useMemo(() => [...(joint4 ? [{ field: JOINT4_FIELD, label: "Joint 4" }] : []), ...JSON.parse(axes)], [joint4, axes]);
}

type XformVals = { x: number; y: number; z: number; rx: number; ry: number; rz: number };

export function SceneEditorPanel({ onOverrideChange, selected, onSelect, gizmoMode, gizmoSpace, onGizmoMode, onGizmoSpace, pendingTransform, onFocusObject }: {
  onOverrideChange?: (o: Cell3DOverride | null) => void;
  /** The prop/part selected in the 3D view (null = none) — expands + highlights that entry here. */
  selected?: Cell3DObjectSel | null;
  /** Select a prop/part in the 3D view when its entry is tapped here. */
  onSelect?: (t: Cell3DObjectSel | null) => void;
  /** The 3D gizmo's mode + frame, and setters — shown on the selected part. */
  gizmoMode?: "translate" | "rotate" | "none";
  gizmoSpace?: "world" | "local" | "robot";
  onGizmoMode?: (m: "translate" | "rotate") => void;
  onGizmoSpace?: (s: "world" | "local" | "robot") => void;
  /** A placement the user just set by dragging the gizmo in the 3D view — applied to that part here. */
  pendingTransform?: { target: Cell3DObjectSel; transform: XformVals; n: number } | null;
  /** Ask the 3D view to frame the camera on a prop/part (e.g. one just added). */
  onFocusObject?: (t: Cell3DObjectSel) => void;
}) {
  const connected = useConnected();

  const [pkgs, setPkgs] = useState<Pkg[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  // The package the user has drilled into (null = the package list). Independent of which package is
  // active on the controller, though entering one also makes it active so the viewer shows it.
  const [enteredId, setEnteredId] = useState<string | null>(null);
  const [rawDoc, setRawDoc] = useState<Record<string, unknown> | null>(null);
  const [workTools, setWorkTools] = useState<CellTool[]>([]);
  const [workFix, setWorkFix] = useState<CellFixture[]>([]);
  const [workParts, setWorkParts] = useState<CellFixture[]>([]);
  const [savedKey, setSavedKey] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // New-package name entry (shown inline in the list).
  // The open package's name — always editable (like a program's), saved with the rest by Save.
  const [workName, setWorkName] = useState("");
  const [adding, setAdding] = useState<"fixture" | "part" | null>(null);
  const turnAxes = useTurnAxes(connected);
  const [savedName, setSavedName] = useState("");

  const loadCells = useCallback(async () => {
    try {
      const ack = (await robotClient.sendCommand("GetCells")) as { cells?: Pkg[]; activeCellId?: string | null };
      setPkgs(Array.isArray(ack?.cells) ? ack.cells : []);
      setActiveId(ack?.activeCellId ?? null);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const loadDoc = useCallback(async (id: string | null) => {
    setError(null);
    setExpanded(null);
    if (!id) { setRawDoc(null); setWorkTools([]); setWorkFix([]); setWorkParts([]); setSavedKey(workKey([], [], [])); return; }
    const base = robotClient.httpBaseUrl();
    if (!base) return;
    try {
      const res = await fetch(`${base}/cells/${encodeURIComponent(id)}/cell.json`);
      if (!res.ok) throw new Error(`cell.json ${res.status}`);
      const doc = (await res.json()) as Record<string, unknown>;
      const t = Array.isArray(doc.tools) ? (doc.tools as CellTool[]) : [];
      const f = Array.isArray(doc.fixtures) ? (doc.fixtures as CellFixture[]) : [];
      const p = Array.isArray(doc.parts) ? (doc.parts as CellFixture[]) : [];
      setRawDoc(doc);
      const nm = typeof doc.name === "string" ? doc.name : "";
      setWorkName(nm); setSavedName(nm);
      setWorkTools(clone(t));
      setWorkFix(clone(f));
      setWorkParts(clone(p));
      setSavedKey(workKey(t, f, p));
    } catch (e) {
      setError(String(e));
      setRawDoc(null); setWorkTools([]); setWorkFix([]); setWorkParts([]);
    }
  }, []);

  useEffect(() => { if (connected) void loadCells(); }, [connected, loadCells]);
  useEffect(() => { void loadDoc(enteredId); }, [enteredId, loadDoc]);

  const override = useMemo<Cell3DOverride>(() => ({ tools: workTools, fixtures: workFix, parts: workParts }), [workTools, workFix, workParts]);
  const dirty = useMemo(
    () => workKey(workTools, workFix, workParts) !== savedKey || (workName.trim() !== "" && workName.trim() !== savedName),
    [workTools, workFix, workParts, savedKey, workName, savedName],
  );

  // Preview the working scene in the shared viewer while inside a package; null in the list view so
  // the viewer shows the controller's live cell.
  useEffect(() => { onOverrideChange?.(enteredId ? override : null); }, [override, enteredId, onOverrideChange]);
  useEffect(() => () => onOverrideChange?.(null), [onOverrideChange]);

  // Selecting a prop/part in the 3D view expands + reveals its entry here.
  useEffect(() => {
    if (!selected) return;
    setExpanded(`${selected.kind === "part" ? "part" : "fix"}:${selected.id}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.kind, selected?.id]);

  // A gizmo drag in the 3D view commits a new placement — write it onto that part's transform here.
  useEffect(() => {
    if (!pendingTransform) return;
    const { target, transform } = pendingTransform;
    const put = (a: CellFixture[]) => a.map(f => (f.id === target.id ? { ...f, transform: { ...transform } } : f));
    if (target.kind === "part") setWorkParts(put); else setWorkFix(put);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingTransform?.n]);

  const entered = pkgs.find(p => p.id === enteredId) ?? null;

  // ── navigation ───────────────────────────────────────────────────────────────
  const enterPkg = async (id: string) => {
    setBusy(true); setError(null);
    try {
      if (activeId !== id) { await robotClient.sendCommand("SetActiveCell", { id }); setActiveId(id); }
      setEnteredId(id);
      await loadCells();
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  };
  const leavePkg = () => {
    if (dirty) Alert.alert("Discard changes?", "Leaving will discard your unsaved edits to this package.", [
      { text: "Cancel", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => setEnteredId(null) },
    ]);
    else setEnteredId(null);
  };

  // One tap: create "Cell N" (the lowest free number) and open it — naming is optional, from inside.
  const createPkg = async () => {
    const used = new Set(pkgs.map(p => /^Cell (\d+)$/.exec(p.name.trim())?.[1]).filter(Boolean).map(Number));
    let n = 1; while (used.has(n)) n++;
    setBusy(true); setError(null);
    try {
      const ack = (await robotClient.sendCommand("CreateCell", { name: `Cell ${n}` })) as { ok?: boolean; cellId?: string; error?: string; message?: string };
      if (!ack?.ok || !ack.cellId) { setError(ack?.message || "Could not create the package"); return; }
      await loadCells();
      await enterPkg(ack.cellId);
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  };

  const deletePkg = (p: Pkg) => Alert.alert("Delete package", `Delete "${p.name}" from the controller? This cannot be undone.`, [
    { text: "Cancel", style: "cancel" },
    {
      text: "Delete", style: "destructive", onPress: async () => {
        setBusy(true); setError(null);
        try { await robotClient.sendCommand("DeleteCell", { id: p.id }); if (enteredId === p.id) setEnteredId(null); await loadCells(); }
        catch (e) { setError(String(e)); }
        finally { setBusy(false); }
      },
    },
  ]);

  // ── mutations ──────────────────────────────────────────────────────────────
  const patchFix = (i: number, patch: Partial<CellFixture>) => setWorkFix(a => a.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const patchFixT = (i: number, patch: CellTransform) => setWorkFix(a => a.map((f, j) => (j === i ? { ...f, transform: { ...(f.transform ?? {}), ...patch } } : f)));
  const patchPart = (i: number, patch: Partial<CellFixture>) => setWorkParts(a => a.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const patchPartT = (i: number, patch: CellTransform) => setWorkParts(a => a.map((f, j) => (j === i ? { ...f, transform: { ...(f.transform ?? {}), ...patch } } : f)));

  const freshId = (prefix: string) => {
    const all = new Set([...workFix, ...workParts].map(x => x.id));
    let i = 1, id = `${prefix}-${i}`;
    while (all.has(id)) id = `${prefix}-${++i}`;
    return id;
  };
  // Add a prop/part, then select it + frame the camera on it so the user lands on the new object
  // (instead of the whole scene reframing).
  const addItem = (kind: "fixture" | "part", type: SceneModelType) => {
    setAdding(null);
    let item = newItem(freshId(kind === "part" ? "part" : "prop"), type, kind === "part" ? PART_COLOR : PROP_COLOR);
    // The one axis there is turns a new table; a new part goes on the one table there is.
    if (type === "turntable" && turnAxes.length === 1) item = withModel(item, item.model as SceneModel, PROP_COLOR, { field: turnAxes[0].field });
    if (kind === "part" && tables.length === 1) item = { ...item, on: tables[0].id, transform: { x: 0, y: 0, z: 0 } };
    (kind === "part" ? setWorkParts : setWorkFix)(a => [...a, item]);
    onSelect?.({ kind, id: item.id });
    onFocusObject?.({ kind, id: item.id });
  };

  // ── rotary tables, and what sits on them ──
  const tables = workFix.filter(f => !!platformOf(f));
  /** Where a table's top is, so that a part taken off it stays there. */
  const topOf = (t: CellFixture): CellTransform => ({ x: num(t.transform?.x), y: num(t.transform?.y), z: num(t.transform?.z) + num(platformOf(t)?.mount?.[2]) });
  const offTable = (f: CellFixture, table: CellFixture | undefined): CellFixture => {
    const { on: _on, ...rest } = f;
    return { ...rest, transform: table ? { ...f.transform, ...topOf(table) } : f.transform };
  };
  const putOn = (f: CellFixture, id: string | null): CellFixture =>
    id === (f.on ?? null) ? f : id ? { ...f, on: id, transform: { x: 0, y: 0, z: 0, rz: f.transform?.rz ?? 0 } } : offTable(f, workFix.find(t => t.id === f.on));

  const dupFix = (i: number) => setWorkFix(a => {
    const src = a[i]; const base = (src.id || "prop").replace(/-copy(-\d+)?$/, "");
    let id = `${base}-copy`, n = 2; while (a.some(f => f.id === id)) id = `${base}-copy-${n++}`;
    const out = a.slice(); out.splice(i + 1, 0, { ...clone(src), id, name: src.name ? `${src.name} copy` : id }); return out;
  });
  const dupPart = (i: number) => setWorkParts(a => {
    const src = a[i]; const base = (src.id || "part").replace(/-copy(-\d+)?$/, "");
    let id = `${base}-copy`, n = 2; while (a.some(f => f.id === id)) id = `${base}-copy-${n++}`;
    const out = a.slice(); out.splice(i + 1, 0, { ...clone(src), id, name: src.name ? `${src.name} copy` : id }); return out;
  });
  const removeFix = (i: number) => {
    const f = workFix[i];
    Alert.alert("Remove prop", `Remove "${f.name || f.id}" from the scene?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => {
        const off = (a: CellFixture[]) => a.map(x => (x.on === f.id ? offTable(x, f) : x));
        setWorkFix(a => off(a.filter((_, j) => j !== i)));
        setWorkParts(off);
      } },
    ]);
  };
  const removePart = (i: number) => {
    const f = workParts[i];
    Alert.alert("Remove part", `Remove "${f.name || f.id}" from the scene?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => setWorkParts(a => a.filter((_, j) => j !== i)) },
    ]);
  };

  const save = async () => {
    if (!rawDoc || !enteredId) return;
    setBusy(true); setError(null);
    const name = workName.trim() || savedName;
    const doc = { ...rawDoc, name, tools: workTools, fixtures: workFix, parts: workParts };
    try {
      await robotClient.sendCommand("UpdateCell", { id: enteredId, cell: doc });
      setSavedKey(workKey(workTools, workFix, workParts));
      setRawDoc(doc); setSavedName(name); setWorkName(name);
      await loadCells();
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  };


  // ── render: package list ───────────────────────────────────────────────────
  // Styled like the program editor: an uppercase section label (count + info tip) over a soft white
  // card whose rows are separated by inset hairlines, with the "+ Add …" action as the card's last row.
  if (!entered) {
    return (
      <ScrollView style={styles.panel} contentContainerStyle={styles.panelContent} keyboardShouldPersistTaps="handled">
        {error ? <View style={styles.errCard}><Text style={styles.errText}>{error}</Text></View> : null}

        <SectionLabel title="CELL PACKAGES" count={pkgs.length}
          tip="A cell package is a saved scene: the props and parts drawn around the robot. Open one to arrange it; the active package is what every 3D view shows." />
        {/* One card per package, like the Programs list; the dashed card under them adds one. */}
        {pkgs.length === 0 ? (
          <Text style={styles.emptyPkgs}>No cell packages yet. Create one below, or upload a package to the controller.</Text>
        ) : null}
        {pkgs.map(p => (
          <Card key={p.id} onPress={busy ? undefined : () => enterPkg(p.id)} padded={false} style={styles.pkgCard}>
            <IconTile size={44} color={p.active ? colors.accentSoft : colors.background}>
              <Package size={22} color={p.active ? colors.accent : colors.textMuted} />
            </IconTile>
            <View style={styles.pkgBody}>
              <View style={styles.pkgNameRow}>
                <Text style={styles.pkgName} numberOfLines={1}>{p.name}</Text>
                {p.active ? <StatusPill label="Active" tone="success" /> : null}
              </View>
              <Text style={styles.rowSub}>{p.tools} tool{p.tools === 1 ? "" : "s"} · {p.fixtures} prop{p.fixtures === 1 ? "" : "s"}</Text>
            </View>
            <DeleteIconButton onPress={() => deletePkg(p)} />
          </Card>
        ))}
        <Button variant="dashed" label="New Package" icon={<Plus size={16} color={colors.accent} />}
          style={styles.addCard} textStyle={{ color: colors.accent }} disabled={busy}
          onPress={createPkg} />
      </ScrollView>
    );
  }

  // ── render: one package ──────────────────────────────────────────────────────
  const itemRows = (list: CellFixture[], kind: "fixture" | "part") => list.map((f, i) => {
    const key = `${kind === "fixture" ? "fix" : "part"}:${f.id}`; const open = expanded === key; const on = f.enabled !== false;
    const isSel = !!selected && selected.kind === kind && selected.id === f.id;
    const patch = kind === "fixture" ? patchFix : patchPart;
    return (
      <View key={f.id}>
        {i > 0 ? <View style={styles.sep} /> : null}
        <ItemHeader icon={kind === "fixture" ? <Layers size={16} color={on ? colors.accent : colors.textFaint} /> : <Puzzle size={16} color={on ? colors.accent : colors.textFaint} />}
          name={f.name || f.id} sub={f.on ? `On ${workFix.find(t => t.id === f.on)?.name ?? "a table"}` : placeSummary(f.transform)} highlighted={isSel}
          on={on} onToggle={v => patch(i, { enabled: v })} open={open}
          onToggleOpen={() => { const willOpen = !open; setExpanded(willOpen ? key : null); onSelect?.(willOpen ? { kind, id: f.id } : null); }} />
        {open ? (
          <View style={styles.body}>
            {isSel && onGizmoMode && onGizmoSpace && (
              <GizmoBar mode={gizmoMode} space={gizmoSpace} onMode={onGizmoMode} onSpace={onGizmoSpace} />
            )}
            <Input value={f.name ?? ""} onChangeText={name => patch(i, { name })} placeholder="Name" returnKeyType="done" accessibilityLabel="Name" />
            <ModelFields item={f} color={kind === "part" ? PART_COLOR : PROP_COLOR} onChange={next => patch(i, next)} />
            {platformOf(f) ? (
              <Choice label="Turned by" value={turnDriveOf(f)?.field ?? ""}
                options={[{ value: "", label: "Nothing" }, ...withCurrent(turnAxes, turnDriveOf(f)?.field)]}
                hint={turnAxes.length ? undefined : "Set an auxiliary axis up as Rotary on the I/O page, and it shows here."}
                onChange={field => patch(i, withModel(f, modelOf(f) ?? newModel("turntable"), PROP_COLOR, field ? { ...turnDriveOf(f), field } : null))} />
            ) : null}
            {turnDriveOf(f) ? (
              <Choice label="Direction" value={turnDriveOf(f)!.reverse ? "cw" : "ccw"}
                options={[{ value: "ccw", label: "Counterclockwise" }, { value: "cw", label: "Clockwise" }]}
                onChange={v => patch(i, withModel(f, modelOf(f) ?? newModel("turntable"), PROP_COLOR, { ...(turnDriveOf(f) as TurnDrive), reverse: v === "cw" }))} />
            ) : null}
            {!platformOf(f) && tables.length > 0 ? (
              <Choice label="Sits on" value={f.on ?? ""} options={[{ value: "", label: "Nothing" }, ...tables.map(t => ({ value: t.id, label: t.name || "Rotary table" }))]}
                hint={f.on ? "It turns with the table. The position is from the middle of its top." : undefined}
                onChange={id => (kind === "fixture" ? setWorkFix : setWorkParts)(a => a.map((x, j) => (j === i ? putOn(x, id || null) : x)))} />
            ) : null}
            <TransformFields t={f.transform} onChange={p => (kind === "fixture" ? patchFixT : patchPartT)(i, p)} />
            <View style={styles.rowBtns}>
              <Button label="Duplicate" size="sm" variant="secondary" icon={<Copy size={14} color={colors.textSecondary} />} onPress={() => (kind === "fixture" ? dupFix : dupPart)(i)} style={styles.flexBtn} />
              <Button label="Remove" size="sm" variant="dangerSoft" icon={<Trash2 size={14} color={colors.danger} />} onPress={() => (kind === "fixture" ? removeFix : removePart)(i)} style={styles.flexBtn} />
            </View>
          </View>
        ) : null}
      </View>
    );
  });

  return (
    <View style={styles.panel}>
      <ScrollView style={styles.panel} contentContainerStyle={styles.panelContent} keyboardShouldPersistTaps="handled">
        {/* The open package: a card with a header (back to the package list + Active) and the name
            in an input box, always editable like a program's name — saved with everything by Save. */}
        <View style={[styles.card, styles.nameCard]}>
          <Pressable style={({ pressed }) => [styles.nameHead, pressed && styles.rowPressed]} onPress={leavePkg} accessibilityLabel="Back to packages">
            <ChevronLeft size={15} color={colors.textMuted} />
            <Text style={styles.nameHeadText}>CELL PACKAGE</Text>
            <View style={{ flex: 1 }} />
            {entered.active ? <StatusPill label="Active" tone="success" /> : null}
          </Pressable>
          <Input
            value={workName}
            onChangeText={setWorkName}
            placeholder="Package name…"
            returnKeyType="done"
            accessibilityLabel="Package name"
          />
        </View>

        {error ? <View style={styles.errCard}><Text style={styles.errText}>{error}</Text></View> : null}

        {/* Tool models now live on each controller tool (Space → Tools), not in the cell package. */}

        <SectionLabel title="PROPS" count={workFix.length}
          tip="Props are the things around the robot: tables, fixtures, rotary tables. Tap one to place it with the 3D handles or exact values; the eye shows or hides it." />
        <View style={styles.card}>
          {workFix.length === 0 ? <Text style={styles.emptyText}>No props yet. Tap + to place a fixture in the scene.</Text> : itemRows(workFix, "fixture")}
          <AddRow label="Add Prop" border={workFix.length > 0} onPress={() => setAdding("fixture")} accessibilityLabel="Add prop" />
        </View>

        <SectionLabel title="PARTS" count={workParts.length}
          tip="Parts are the workpieces the robot handles. Place them the same way as props, or put one on a rotary table to turn with it." />
        <View style={styles.card}>
          {workParts.length === 0 ? <Text style={styles.emptyText}>No parts yet. Tap + to place a workpiece in the scene.</Text> : itemRows(workParts, "part")}
          <AddRow label="Add Part" border={workParts.length > 0} onPress={() => setAdding("part")} accessibilityLabel="Add part" />
        </View>
      </ScrollView>

      <BottomSheet visible={adding !== null} onClose={() => setAdding(null)} title={adding === "part" ? "Add Part" : "Add Prop"}>
        {(adding === "part" ? PART_MODELS : PROP_MODELS).map((t, n) => (
          <Pressable key={t} style={({ pressed }) => [styles.modelRow, n > 0 && styles.addRowBorder, pressed && styles.rowPressed]}
            onPress={() => addItem(adding === "part" ? "part" : "fixture", t)} accessibilityRole="button" accessibilityLabel={SCENE_MODELS[t].label}>
            <Text style={styles.rowName}>{SCENE_MODELS[t].label}</Text>
            <Text style={styles.rowSub}>{SCENE_MODELS[t].description}</Text>
          </Pressable>
        ))}
      </BottomSheet>

      {/* Bottom action bar, like the program builder's footer. */}
      <View style={styles.footer}>
        {dirty ? <Text style={styles.footerNote} numberOfLines={1}>Unsaved changes</Text> : null}
        <View style={{ flex: 1 }} />
        <ActionButton label="Revert" icon={<RotateCcw size={14} color={colors.textSecondary} />} disabled={!dirty || busy}
          style={styles.revertBtn} textStyle={styles.revertText} onPress={() => loadDoc(enteredId)} />
        {dirty || busy ? (
          <ActionButton label="Save" icon={<Save size={14} color={colors.onAccent} />} loading={busy}
            style={styles.saveBtn} textStyle={styles.saveText} spinnerColor={colors.onAccent} onPress={save} />
        ) : (
          <ActionButton label="Saved" icon={<Check size={14} color={colors.textFaint} />} disabled
            style={[styles.saveBtn, styles.saveBtnOff]} textStyle={[styles.saveText, styles.saveTextOff]} onPress={save} />
        )}
      </View>
    </View>
  );
}

// ── pieces ─────────────────────────────────────────────────────────────────────

/** The axis a table is set to stays listed when the robot no longer has it. */
const withCurrent = (axes: { field: string; label: string }[], field: string | undefined) =>
  [...axes.map(a => ({ value: a.field, label: a.label })), ...(field && !axes.some(a => a.field === field) ? [{ value: field, label: "Not available" }] : [])];

/** One of a few, as chips that wrap. */
function Choice({ label, value, options, hint, onChange }: {
  label: string; value: string; options: { value: string; label: string }[]; hint?: string; onChange: (v: string) => void;
}) {
  return (
    <View style={styles.gizmo}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.chips}>
        {options.map(o => (
          <Pressable key={o.value} style={[styles.chip, o.value === value && styles.chipOn]} onPress={() => onChange(o.value)}
            accessibilityRole="radio" accessibilityState={{ checked: o.value === value }} accessibilityLabel={`${label}: ${o.label}`}>
            <Text style={[styles.chipText, o.value === value && styles.chipTextOn]} numberOfLines={1}>{o.label}</Text>
          </Pressable>
        ))}
      </View>
      {hint ? <Text style={styles.rowSub}>{hint}</Text> : null}
    </View>
  );
}

/** The sizes of an item that is built from shapes (nothing for one drawn from a model file). */
function ModelFields({ item, color, onChange }: { item: CellFixture; color: RGB; onChange: (next: CellFixture) => void }) {
  const model = modelOf(item);
  if (!model) return null;
  const { fields } = SCENE_MODELS[model.type];
  const cols = fields.length === 4 ? 2 : 3;
  const rows = Array.from({ length: Math.ceil(fields.length / cols) }, (_, r) => fields.slice(r * cols, r * cols + cols));
  return (
    <View style={{ gap: spacing.xs }}>
      {rows.map((row, r) => (
        <View key={r} style={styles.stepGrid}>
          {row.map(f => (
            <Stepper key={f.key} label={f.label} unit="mm" value={num(Number(model[f.key] ?? f.value))} step={f.key === "wall" ? 0.5 : POS_STEP}
              onChange={v => onChange(withModel(item, { ...model, [f.key]: Math.max(f.min, v) }, color))} />
          ))}
        </View>
      ))}
    </View>
  );
}

/** The builder's section label: uppercase caption + count pill, info tip on the right. */
function SectionLabel({ title, count, tip }: { title: string; count?: number; tip?: string }) {
  return (
    <View style={styles.sectionRow}>
      <Text style={styles.sectionLabel}>{title}</Text>
      {count ? <Text style={styles.sectionCount}>{count}</Text> : null}
      <View style={{ flex: 1 }} />
      {tip ? <InfoTip text={tip} /> : null}
    </View>
  );
}

/** The card's last row: "+ Add …" in the accent, like the builder's Add Variable / Add Point. */
function AddRow({ label, border, onPress, accessibilityLabel, icon }: { label: string; border: boolean; onPress: () => void; accessibilityLabel?: string; icon?: React.ReactNode }) {
  return (
    <Pressable style={({ pressed }) => [styles.addRow, border && styles.addRowBorder, pressed && styles.rowPressed]} onPress={onPress} accessibilityLabel={accessibilityLabel ?? label}>
      {icon ?? <Plus size={13} color={colors.accent} />}
      <Text style={styles.addText}>{label}</Text>
    </Pressable>
  );
}

function ItemHeader({ icon, name, sub, on, onToggle, open, onToggleOpen, highlighted }: {
  icon: React.ReactNode; name: string; sub: string; on: boolean;
  onToggle: (v: boolean) => void; open: boolean; onToggleOpen: () => void; highlighted?: boolean;
}) {
  return (
    <View style={[styles.row, highlighted && styles.rowSel]}>
      <Pressable style={styles.itemMain} onPress={onToggleOpen}>
        {open ? <ChevronDown size={15} color={colors.textMuted} /> : <ChevronRight size={15} color={colors.textMuted} />}
        {icon}
        <View style={styles.rowText}>
          <Text style={[styles.rowName, !on && styles.rowOff]} numberOfLines={1}>{name}</Text>
          <Text style={styles.rowSub} numberOfLines={1}>{sub}</Text>
        </View>
      </Pressable>
      {/* Show / hide in the scene (an icon toggle, like the builder's row actions). */}
      <Pressable style={[styles.eyeBtn, !on && styles.eyeBtnOff]} onPress={() => onToggle(!on)} hitSlop={6}
        accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={on ? `Hide ${name}` : `Show ${name}`}>
        {on ? <Eye size={15} color={colors.accent} /> : <EyeOff size={15} color={colors.textFaint} />}
      </Pressable>
    </View>
  );
}

function TransformFields({ t, onChange }: { t: CellTransform | undefined; onChange: (patch: CellTransform) => void }) {
  return (
    <View>
      <View style={styles.stepGrid}>
        <Stepper label="X" unit="mm" value={num(t?.x)} step={POS_STEP} onChange={v => onChange({ x: v })} />
        <Stepper label="Y" unit="mm" value={num(t?.y)} step={POS_STEP} onChange={v => onChange({ y: v })} />
        <Stepper label="Z" unit="mm" value={num(t?.z)} step={POS_STEP} onChange={v => onChange({ z: v })} />
      </View>
      <View style={styles.stepGrid}>
        <Stepper label="RX" unit="°" value={num(t?.rx)} step={ROT_STEP} onChange={v => onChange({ rx: v })} />
        <Stepper label="RY" unit="°" value={num(t?.ry)} step={ROT_STEP} onChange={v => onChange({ ry: v })} />
        <Stepper label="RZ" unit="°" value={num(t?.rz)} step={ROT_STEP} onChange={v => onChange({ rz: v })} />
      </View>
    </View>
  );
}

function Stepper({ label, unit, value, step, onChange }: {
  label: string; unit: string; value: number; step: number; onChange: (v: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? String(round1(value));
  return (
    <View style={styles.stepper}>
      <Text style={styles.stepLabel}>{label} <Text style={styles.stepUnit}>{unit}</Text></Text>
      <View style={styles.stepCtl}>
        <Pressable style={styles.stepBtn} onPress={() => onChange(round1(value - step))} accessibilityLabel={`${label} minus`}>
          <Minus size={15} color={colors.textSecondary} />
        </Pressable>
        <TextInput style={styles.stepInput} value={shown} keyboardType="numbers-and-punctuation" selectTextOnFocus
          onFocus={() => setText(String(round1(value)))} onChangeText={setText}
          onBlur={() => { const n = parseFloat((text ?? "").replace(",", ".")); if (isFinite(n)) onChange(round1(n)); setText(null); }} />
        <Pressable style={styles.stepBtn} onPress={() => onChange(round1(value + step))} accessibilityLabel={`${label} plus`}>
          <Plus size={15} color={colors.textSecondary} />
        </Pressable>
      </View>
    </View>
  );
}

function GizmoBar({ mode, space, onMode, onSpace }: {
  mode?: "translate" | "rotate" | "none"; space?: "world" | "local" | "robot";
  onMode: (m: "translate" | "rotate") => void; onSpace: (s: "world" | "local" | "robot") => void;
}) {
  // Segmented controls, like the builder's Blocks / Text and the jog page's Buttons / Joystick.
  return (
    <View style={styles.gizmo}>
      <Text style={styles.fieldLabel}>3D handles · drag in the view to place</Text>
      <SegmentedControl size="sm" value={mode === "rotate" ? "rotate" : "translate"} onChange={onMode}
        options={[{ label: "Move", value: "translate" }, { label: "Rotate", value: "rotate" }]} />
      <SegmentedControl size="sm" value={space ?? "world"} onChange={onSpace}
        options={[{ label: "Global", value: "world" }, { label: "Part", value: "local" }, { label: "Robot", value: "robot" }]} />
    </View>
  );
}

const placeSummary = (t: CellTransform | undefined) =>
  t ? `(${Math.round(num(t.x))}, ${Math.round(num(t.y))}, ${Math.round(num(t.z))}) mm` : "At origin";

const styles = StyleSheet.create({
  panel: { flex: 1 },
  panelContent: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.xl, gap: spacing.sm },

  // Section label row — the builder's VARIABLES / POINTS header.
  sectionRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.sm },
  sectionLabel: { fontSize: 11, fontWeight: "700", color: colors.textMuted, letterSpacing: 0.8 },
  sectionCount: { fontSize: 11, fontWeight: "700", color: colors.textFaint, backgroundColor: colors.surface, borderRadius: radii.pill, paddingHorizontal: spacing.sm, paddingVertical: 1 },

  // Soft white card with inset separators — the builder's variables card.
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, overflow: "hidden", paddingVertical: spacing.xs, ...shadows.soft },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginHorizontal: 14 },
  // Rows and their buttons don't select text on web: quick taps on the eye / chevron / ± are a
  // double-click to the browser, which would otherwise highlight the name instead of toggling.
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10, userSelect: "none" },
  rowPressed: { backgroundColor: colors.surfaceMuted },
  rowSel: { backgroundColor: colors.accentSoft },
  rowText: { flex: 1, minWidth: 0 },
  rowName: { fontSize: 14, fontWeight: "700", color: colors.text },
  rowOff: { color: colors.textFaint },
  rowSub: { fontSize: 12, color: colors.textMuted, marginTop: 1 },
  itemMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, minWidth: 0 },
  eyeBtn: { userSelect: "none", width: 30, height: 30, borderRadius: radii.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.accentSoft },
  eyeBtnOff: { backgroundColor: colors.surfaceMuted },

  emptyText: { fontSize: 13, color: colors.textFaint, paddingHorizontal: 14, paddingVertical: spacing.md, lineHeight: 18 },
  addRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, paddingVertical: spacing.md },
  modelRow: { paddingVertical: spacing.md, gap: 1 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, maxWidth: "100%" },
  chipOn: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  chipText: { fontSize: 13, color: colors.textSecondary },
  chipTextOn: { color: colors.accent, fontWeight: "600" },
  addRowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  addText: { fontSize: 13, fontWeight: "600", color: colors.accent },
  createBox: { gap: spacing.sm, paddingHorizontal: 14, paddingVertical: spacing.md },
  // Package list: Programs-style cards + a dashed add card.
  nameCard: { paddingHorizontal: 14, paddingTop: spacing.xs, paddingBottom: 14, gap: spacing.sm },
  nameHead: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 36, marginHorizontal: -6, paddingHorizontal: 6, borderRadius: radii.sm },
  nameHeadText: { fontSize: 11, fontWeight: "700", color: colors.textMuted, letterSpacing: 0.8 },
  pkgCard: { flexDirection: "row", alignItems: "center", padding: spacing.md + 2, gap: spacing.md },
  pkgBody: { flex: 1, minWidth: 0, gap: 2 },
  pkgNameRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  pkgName: { fontSize: 15, fontWeight: "700", color: colors.text, flexShrink: 1 },
  emptyPkgs: { fontSize: 13, color: colors.textFaint, lineHeight: 18 },
  addCard: { borderWidth: 1.5, borderColor: colors.accent, borderRadius: radii.lg, paddingVertical: spacing.md + 2 },

  errCard: { backgroundColor: colors.dangerSoft, borderRadius: radii.md, padding: spacing.md },
  errText: { fontSize: 13, color: colors.danger },

  // Expanded item body.
  body: { paddingHorizontal: 14, paddingBottom: spacing.md, gap: spacing.sm },
  gizmo: { gap: spacing.xs + 2 },
  fieldLabel: { fontSize: 12, fontWeight: "600", color: colors.textSecondary },
  rowBtns: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs },
  flexBtn: { flex: 1 },

  stepGrid: { flexDirection: "row", gap: spacing.sm },
  stepper: { flex: 1, minWidth: 0 },
  stepLabel: { fontSize: 11, fontWeight: "600", color: colors.textMuted, marginBottom: 3, textAlign: "center" },
  stepUnit: { color: colors.textFaint, fontWeight: "400" },
  stepCtl: { flexDirection: "row", alignItems: "center", backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, overflow: "hidden" },
  stepBtn: { userSelect: "none", paddingVertical: spacing.sm, paddingHorizontal: spacing.xs + 2 },
  stepInput: { flex: 1, minWidth: 0, textAlign: "center", fontFamily: typo.mono.fontFamily, fontSize: 13, color: colors.text, paddingVertical: spacing.xs, paddingHorizontal: 2 },

  // Bottom action bar — the builder's footer (Exit / Save).
  footer: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, paddingTop: 10, paddingBottom: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, backgroundColor: colors.background },
  footerNote: { fontSize: 12, color: colors.textMuted, flexShrink: 1 },
  revertBtn: { flexDirection: "row", alignItems: "center", gap: spacing.xs + 2, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  revertText: { color: colors.textSecondary, fontSize: 13, fontWeight: "600" },
  saveBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm, backgroundColor: colors.accent, borderRadius: radii.md, paddingVertical: spacing.sm, paddingHorizontal: 20, minWidth: 96, ...shadows.soft },
  saveBtnOff: { backgroundColor: colors.surfaceMuted, shadowOpacity: 0, elevation: 0 },
  saveTextOff: { color: colors.textFaint },
  saveText: { fontSize: 14, fontWeight: "700", color: colors.onAccent },
});
