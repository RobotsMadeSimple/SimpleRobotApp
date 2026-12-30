import { Tabs } from "expo-router";
import { Boxes } from "lucide-react-native";
import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { Cell3DView } from "@/src/components/ui/cell3d/Cell3DView";
import { ArrayCellSheet } from "@/src/components/space/ArrayCellSheet";
import { CellPickerSheet } from "@/src/components/space/CellPickerSheet";
import { PointActionSheet, usePointPick } from "@/src/components/space/PointActionSheet";
import { SceneEditorPanel } from "@/src/components/space/SceneEditorPanel";
import { useSpaceSets } from "@/src/components/space/space3d";
import type { Cell3DObjectSel, Cell3DOptions } from "@/src/components/ui/cell3d/bridge";
import type { Cell3DOverride } from "@/src/components/ui/cell3d/cell3dViewTypes";
import { Button, colors, PageHeader, PositionReadout, radii, spacing } from "@/src/components/ui/kit";
import { NotConnectedOverlay } from "@/src/components/ui/NotConnectedOverlay";
import { usePaneLayout } from "@/src/components/ui/responsive";
import { useConnected, useRobotStatus } from "@/src/providers/RobotProvider";

/**
 * Full-screen live 3D view of the robot and its cell (the controller's active cell package, or the
 * built-in model): orbit / pan / zoom, preset views, the TCP, taught points, locals and a tool-path
 * trail, plus the saved grids / stacks behind the Arrays chip. The position readout underneath is the
 * same world TCP the view draws.
 *
 * The scene editor lives here too, as a collapsible panel toggled from the header: a vertical
 * tool-bar beside the view on wide screens, a bottom section under the view on narrow ones. Its edits
 * preview live in this same viewer (a local cell override) until saved.
 */
const VIEW_OPTIONS: Cell3DOptions = { trail: true, locals: false, sets: false, cellPicker: true, toggles: ["points", "locals", "sets", "trail", "ground", "robot", "workcell"] };

export default function View3DScreen() {
  const s = useRobotStatus();
  const connected = useConnected();
  const pane = usePaneLayout();
  const wide = pane !== "single";
  const fmt = (v?: number) => (v ?? 0).toFixed(1);
  // Tap a point marker to move to it (the shared point action sheet).
  const pick = usePointPick();
  const sets = useSpaceSets();

  // The scene editor is a collapsible panel; its working scene previews in the viewer below.
  const [editing, setEditing] = useState(false);
  const [choosingCell, setChoosingCell] = useState(false);
  const [editorOverride, setEditorOverride] = useState<Cell3DOverride | null>(null);
  // Two-way prop/part selection between the 3D view (click a model) and the editor toolbar.
  const [selectedObject, setSelectedObject] = useState<Cell3DObjectSel | null>(null);
  // Move/rotate gizmo on the selected part + its frame; a selection defaults the gizmo to move.
  const [gizmoMode, setGizmoMode] = useState<"translate" | "rotate" | "none">("none");
  const [gizmoSpace, setGizmoSpace] = useState<"world" | "local" | "robot">("world");
  const [pendingTransform, setPendingTransform] =
    useState<{ target: Cell3DObjectSel; transform: { x: number; y: number; z: number; rx: number; ry: number; rz: number }; n: number } | null>(null);
  // A one-shot "frame the camera on this object" request (e.g. a just-added part); n re-triggers it.
  const [focusRequest, setFocusRequest] = useState<{ target: Cell3DObjectSel; n: number } | null>(null);
  useEffect(() => {
    setGizmoMode(m => (selectedObject ? (m === "none" ? "translate" : m) : "none"));
  }, [selectedObject]);

  const viewer = (
    <Cell3DView
      style={styles.viewer}
      persistKey="screen"
      options={VIEW_OPTIONS}
      sets={sets}
      onPickCell={() => { if (!editing) setChoosingCell(true); }}
      highlight={pick.highlight}
      onPick={pick.onPick}
      cellOverride={editing ? (editorOverride ?? undefined) : undefined}
      selectedObject={editing ? selectedObject : null}
      onSelectObject={setSelectedObject}
      gizmoMode={editing ? gizmoMode : "none"}
      gizmoSpace={gizmoSpace}
      onTransformObject={(target, transform) => setPendingTransform({ target, transform, n: Date.now() })}
      focusObject={editing ? focusRequest : null}
    />
  );

  const readout = (
    <PositionReadout
      inline
      axes={[
        { label: "X", value: fmt(s?.x), unit: "mm" },
        { label: "Y", value: fmt(s?.y), unit: "mm" },
        { label: "Z", value: fmt(s?.z), unit: "mm" },
        { label: "RZ", value: fmt(s?.rz), unit: "°" },
      ]}
    />
  );

  // The editor sits straight on the page background like the program builder's columns (no boxed
  // sidebar / own title bar — the header's Done button closes it).
  const editorPanel = (
    <View style={wide ? styles.sidebar : styles.bottomPanel}>
      <SceneEditorPanel onOverrideChange={setEditorOverride} selected={selectedObject} onSelect={setSelectedObject}
        gizmoMode={gizmoMode} gizmoSpace={gizmoSpace} onGizmoMode={setGizmoMode} onGizmoSpace={setGizmoSpace}
        pendingTransform={pendingTransform} onFocusObject={(target) => setFocusRequest({ target, n: Date.now() })} />
    </View>
  );

  return (
    <View style={styles.root}>
      <Tabs.Screen options={{ tabBarStyle: { display: "none" }, headerShown: false }} />
      <PageHeader
        title="3D View"
        subtitle="Watch the robot and its cell move, live"
        backTo="/space"
        right={
          <Button
            size="sm"
            variant={editing ? "primary" : "secondary"}
            label={editing ? "Done" : "Edit scene"}
            icon={<Boxes size={15} color={editing ? colors.onAccent : colors.accent} />}
            onPress={() => setEditing(v => !v)}
          />
        }
      />

      {wide ? (
        <View style={[styles.body, styles.bodyWide, styles.rowWide]}>
          <View style={styles.mainCol}>
            {viewer}
            {readout}
          </View>
          {editing ? editorPanel : null}
        </View>
      ) : (
        <View style={[styles.body, styles.bodyNarrow]}>
          <View style={[styles.mainCol, editing && styles.mainColEditing]}>
            {viewer}
            {readout}
          </View>
          {editing ? editorPanel : null}
        </View>
      )}

      <PointActionSheet point={pick.point} onClose={pick.close} />
      <CellPickerSheet visible={choosingCell} onClose={() => setChoosingCell(false)} />
      <ArrayCellSheet cell={pick.cell} onClose={pick.close} />
      {!connected && <NotConnectedOverlay />}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1, gap: spacing.md },
  bodyNarrow: { paddingHorizontal: spacing.sm + 2, paddingTop: spacing.sm, paddingBottom: spacing.md },
  bodyWide: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, paddingBottom: spacing.lg },
  // Wide: view + readout on the left, editor tool-bar on the right.
  rowWide: { flexDirection: "row" },
  mainCol: { flex: 1, gap: spacing.md, minWidth: 0 },
  // The view gives way to the readout under it, never the other way: a minimum on the view alone
  // would push the readout out of this column and under the editor.
  mainColEditing: { minHeight: 290 },
  viewer: {
    flex: 1,
    borderRadius: radii.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },

  // The editor column: a fixed-width right column on wide (divided off like the builder's panes),
  // a flexible section under the view on narrow.
  sidebar: {
    width: 360,
    marginVertical: -spacing.md,
    marginRight: -spacing.xl,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: colors.border,
  },
  bottomPanel: {
    flex: 1,
    minHeight: 180,
    marginHorizontal: -(spacing.sm + 2),
    marginBottom: -spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});
