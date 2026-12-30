import type { StyleProp, ViewStyle } from "react-native";

import type { Cell3DObjectSel, Cell3DOptions, Cell3DPath, Cell3DPlayback, Cell3DPreview, Cell3DSet, Cell3DTarget, Cell3DTheme, Cell3DViewName } from "./bridge";
import type { CellFixture, CellTool } from "./cellTypes";

/** Live scene-editor override: replaces the active cell's tools / fixtures / parts without a server round-trip. */
export type Cell3DOverride = {
  tools?: CellTool[]; fixtures?: CellFixture[]; parts?: CellFixture[];
  /** Just the robot and its tool: no props, parts or board pieces from the cell package (e.g. the
   *  tool editor, where the scene would only get in the way). */
  robotOnly?: boolean;
} | null;

export type Cell3DViewProps = {
  style?: StyleProp<ViewStyle>;
  /** Background / overlay theme (the app is light). */
  theme?: Cell3DTheme;
  /** Initial toggles (and which overlay controls show); remembered changes win when `persistKey` is set. */
  options?: Cell3DOptions;
  defaultView?: Cell3DViewName;
  /** Remember toggles + view under this key (AsyncStorage), e.g. "jog". */
  persistKey?: string;
  /** Grids / stacks / marks to draw (the Space tab). */
  sets?: Cell3DSet[];
  /** The item to emphasise, by stable id. */
  highlight?: Cell3DTarget | null;
  /** Pan to the highlighted item when it changes and is off screen. */
  focusHighlight?: boolean;
  /** The item being edited, drawn from its unsaved values. */
  preview?: Cell3DPreview | null;
  /** Scene-editor live preview: override the active cell's tools / fixtures (null = show the real cell). */
  cellOverride?: Cell3DOverride;
  /** Makes the name chip a button for choosing the workcell. */
  onPickCell?: () => void;
  /** A tap on a marker (null = on empty space). */
  onPick?: (target: Cell3DTarget | null) => void;
  /** Select a prop / part in the scene from the toolbar (null = clear); drives the solid outline / gizmo. */
  selectedObject?: Cell3DObjectSel | null;
  /** A prop / part was selected by clicking it in the 3D view (null = deselected). */
  onSelectObject?: (target: Cell3DObjectSel | null) => void;
  /** The move/rotate gizmo on the selected part: "none" hides it. */
  gizmoMode?: "translate" | "rotate" | "none";
  /** The frame the gizmo arrows align to: world (global) or local (part orientation). */
  gizmoSpace?: "world" | "local" | "robot";
  /** The selected part's new placement after a gizmo drag. */
  onTransformObject?: (target: Cell3DObjectSel, transform: { x: number; y: number; z: number; rx: number; ry: number; rz: number }) => void;
  /** Bump this to a fresh non-empty value to grab the current view as a PNG; the reply calls `onViewCapture`. */
  captureToken?: string;
  /** What a capture grabs: the whole view (default) or a close-up of just the tool model. */
  captureSubject?: "view" | "tool";
  /** Frame the camera on a prop/part — `n` bumps to re-trigger (e.g. after adding a part). */
  focusObject?: { target: Cell3DObjectSel; n: number } | null;
  /** A tool path to draw (null = none). Keep the same object until it changes: it can be large. */
  path?: Cell3DPath | null;
  /** Playback of the path; `n` bumps to send it (see the `play` command). */
  play?: { playing?: boolean; t?: number | null; rate?: number; n: number } | null;
  onPlay?: (state: Cell3DPlayback) => void;
  /** A PNG snapshot of the view (data URL), in reply to a `captureToken`. `token` echoes the request. */
  onViewCapture?: (dataUrl: string, token?: string) => void;
};
