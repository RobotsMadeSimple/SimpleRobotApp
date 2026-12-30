// The message contract between the app and the 3D cell viewer page (webviewEntry.ts). On native the
// viewer runs in a WebView (commands via injectJavaScript, events via ReactNativeWebView.postMessage),
// on web in an iframe (postMessage both ways), and in a display page inside the page itself (fed by
// the display bridge's `robot.onCell3d`). Types only — safe to import from the WebView bundle.

import type { CellDef, CellPose, CellTool, RGB } from "./cellTypes";

export type Cell3DViewName = "front" | "side" | "top" | "iso" | "follow";

export type Cell3DTheme = "light" | "dark";

/** A tool model, prop (fixture) or part in the cell, by its kind + stable id — the gizmo/select target. */
export type Cell3DObjectSel = { kind: "fixture" | "part"; id: string };

export type Cell3DToggle = "points" | "locals" | "sets" | "trail" | "ground" | "robot" | "workcell";

export type Cell3DOptions = {
  trail?: boolean;
  /** Draw saved points (default off: most views only need the ones that matter, see pointIds). */
  points?: boolean;
  /** Which saved points `points` draws, by stable id; null / absent = all of them. The Points
   *  chip then reads "Points · N". A highlighted point always draws, whatever these say. */
  pointIds?: string[] | null;
  /** Draw the point name next to each point dot. Default off (just the dots); true = show names. */
  pointLabels?: boolean;
  locals?: boolean;
  /** Grids and stacks (the `sets` command). Default on. */
  sets?: boolean;
  /** The ground plane (floor grid + base axes). Default on. */
  ground?: boolean;
  /** The robot itself. Default on. The tool's position stays marked when it is off. */
  robot?: boolean;
  /** Everything around the robot: props, parts, conveyors. Default on. */
  workcell?: boolean;
  /** The name chip is a button that asks for another workcell (`pickCell` event). */
  cellPicker?: boolean;
  /** Orthographic projection (no perspective) — for lining things up. Default on; false = perspective. */
  ortho?: boolean;
  /** "full": views + toggles; "views": view buttons only; "none": no overlay controls. */
  controls?: "full" | "views" | "none";
  /** Which toggle chips "full" shows, in order. Default: points, locals, trail. */
  toggles?: Cell3DToggle[];
  /** What preset views frame: "robot" (default, plus fixtures) or "items" (also the drawn
   *  points / locals / grids / stacks near the robot) or "path" (the `path` command's path). */
  fit?: "robot" | "items" | "path";
};

/** The active tool as the app knows it (GetTools): its id, name and TCP offset. */
/** The active tool's TCP offset, plus (if the controller Tool defines one) its 3D model — meshes
 * with ABSOLUTE urls (resolved against /tool-assets/<id>/ by the app), mount transform, moving parts. */
export type Cell3DTool =
  | { id: string | null; name: string; x: number; y: number; z: number; model?: Pick<CellTool, "meshes" | "transform" | "moving" | "shapes"> | null }
  | null;

/** A Space item, by its stable id (never its name). */
export type Cell3DItemKind = "point" | "local" | "grid" | "stack" | "tool";
/**
 * An item by stable id. A grid / stack target may also name one cell (zero-based, as programs
 * index them): a pick on a grid's marker carries `row` + `col`, on a stack's `index`. As a
 * highlight, a target with a cell emphasises just that cell; without one, the whole item.
 */
export type Cell3DTarget = { kind: Cell3DItemKind; id: string; row?: number; col?: number; index?: number };

/**
 * A set of positions drawn as one item: a grid (`positions` row-major, rows × cols, drawn as a
 * lattice), a stack (index order, drawn as a line) or plain marks (e.g. taught touches).
 */
export type Cell3DSet = {
  kind: "grid" | "stack" | "marks";
  id: string;
  name?: string;
  positions: CellPose[];
  rows?: number;
  cols?: number;
};

/**
 * The item being edited, drawn highlighted from unsaved values and in place of the saved item with
 * the same id: a local's frame, a grid's / stack's positions, or a tool's TCP at the live flange.
 */
export type Cell3DPreview =
  | { kind: "local"; id?: string; name?: string; pose: CellPose }
  | { kind: "point"; id?: string; name?: string; pose: CellPose }
  | { kind: "set"; set: Cell3DSet }
  /** model: the previewed tool's own 3D model (absolute mesh urls) — drawn on the flange in place of
   *  the active tool's, so a tool being edited shows (and thumbnails) its own model. */
  | { kind: "tool"; id?: string; name?: string; x: number; y: number; z: number; model?: NonNullable<Cell3DTool>["model"] };

/**
 * A conveyor drawn in the cell: the belt along its frame's +X between the window ends (plus a
 * margin), the window shaded on it, and its queued parts as small boxes at their live X.
 */
export type Cell3DConveyor = {
  id: string;
  name?: string;
  /** Conveyor frame in robot base coordinates (mm, rz in degrees); +X = belt travel. */
  frame: { x: number; y: number; z: number; rz: number };
  startMm: number;
  endMm: number;
  /** Sensor position along X (mm), when the conveyor has one. */
  sensorMm?: number | null;
  parts: { id: string; x: number; tracked?: boolean }[];
};

/**
 * A game piece drawn on the board (e.g. a checker), placed at an absolute base-frame point. The app
 * computes these from a plugin's board state and the board fixture's placement; the viewer just draws
 * discs. `king` stacks a second disc; `radius`/`height` default to a checker (mm).
 */
export type Cell3DPiece = {
  x: number; y: number; z: number;
  color: RGB;
  king?: boolean;
  radius?: number;
  height?: number;
};

/**
 * A tool path to draw, and to play back on the robot. `data` is rows of numbers, one row per sample,
 * with the columns named in `fields`: t (seconds), x, y, z, rz (robot coordinates), line, kind
 * (0 = cut, 1 = rapid, 2 = starts a new path) and the robot's joints under their GetStatus names.
 */
export type Cell3DPath = { fields: string[]; data: number[]; /** The path's own zero and axes. */ zero?: CellPose | null; /** What the path's `a` turns: "tool", "joint4" or "aux". */ axis?: string };

/** Playback of the path. `t` null = not playing back: the live robot is shown. */
export type Cell3DPlayback = { t: number | null; playing: boolean; line: number };

/** app → viewer */
export type Cell3DCommand =
  /** The cell to draw. `baseUrl` resolves mesh paths (http://<robot>:9000/cells/<id>/), null = none. */
  | { type: "cell"; cell: CellDef | null; baseUrl: string | null; note?: string; message?: string }
  /** A status snapshot (GetStatus fields: joints, x/y/z/rz, IO, activeToolId, target…). */
  | { type: "status"; status: Record<string, unknown> }
  | { type: "tool"; tool: Cell3DTool }
  | { type: "points"; points: CellPose[] }
  | { type: "locals"; locals: CellPose[] }
  | { type: "theme"; theme: Cell3DTheme }
  | { type: "options"; options: Cell3DOptions }
  | { type: "view"; view: Cell3DViewName }
  | { type: "clearTrail" }
  /** Grids / stacks / marks to draw (replaces the previous sets). */
  | { type: "sets"; sets: Cell3DSet[] }
  /** Emphasise one item (null = none). `focus`: pan to it when it is off screen. */
  | { type: "highlight"; target: Cell3DTarget | null; focus?: boolean }
  /** The item being edited (null = none). */
  | { type: "preview"; preview: Cell3DPreview | null }
  /** Conveyors and their queued parts (replaces the previous ones; sent as the parts move). */
  | { type: "conveyors"; conveyors: Cell3DConveyor[] }
  /** The tool path (null = none). Replacing it keeps the playback time. */
  | { type: "path"; path: Cell3DPath | null }
  /** Play the path back from `t`, or from where it was; `t: null` goes back to the live robot. */
  | { type: "play"; playing?: boolean; t?: number | null; rate?: number }
  /** Game pieces on the board (replaces the previous ones; sent as the game state changes). */
  | { type: "pieces"; pieces: Cell3DPiece[] }
  /** Select a prop / part in the scene (null = clear) — solid outline + the move/rotate gizmo. */
  | { type: "selectObject"; target: Cell3DObjectSel | null }
  /** Frame the camera on one prop / part (e.g. a just-added part), keeping the current view angle.
   *  Tolerant of ordering: if the object isn't in the scene yet it focuses once it appears. */
  | { type: "focusObject"; target: Cell3DObjectSel | null }
  /** The move/rotate gizmo on the selected part: mode + the frame its arrows align to. */
  | { type: "gizmo"; mode?: "translate" | "rotate" | "none"; space?: "world" | "local" | "robot" }
  /** Grab the current view as a PNG data URL; the viewer replies with a `viewCapture` event. `token`
   *  echoes back so the app can match the reply to its request. */
  /** subject "tool": a close-up of the tool model alone (nothing else drawn), framed to fit it. */
  | { type: "captureView"; token?: string; subject?: "view" | "tool" };

/** viewer → app */
export type Cell3DEvent =
  | { type: "ready" }
  /** The user changed a toggle or the view in the overlay. */
  | { type: "options"; options: Cell3DOptions; view: Cell3DViewName }
  /** The name chip was tapped (`cellPicker`). */
  | { type: "pickCell" }
  /** A tap (not a drag) on a point / local / grid cell / stack slot marker; null = on empty space. */
  | { type: "pick"; target: Cell3DTarget | null }
  /** A prop / part was selected (click) or hovered in the scene; null = deselected / nothing hovered. */
  | { type: "selectObject"; target: Cell3DObjectSel | null }
  | { type: "hoverObject"; target: Cell3DObjectSel | null }
  /** The selected part's new placement after a gizmo drag (mm + R = Rz·Ry·Rx degrees). */
  | { type: "transformObject"; target: Cell3DObjectSel; transform: { x: number; y: number; z: number; rx: number; ry: number; rz: number } }
  /** Where the playback is: on every change, and about ten times a second while it plays. */
  | ({ type: "play" } & Cell3DPlayback)
  /** A snapshot of the view as a PNG data URL, in reply to a `captureView` command. */
  | { type: "viewCapture"; token?: string; dataUrl: string }
  | { type: "error"; message: string };

export type Cell3DController = {
  apply(cmd: Cell3DCommand): void;
  destroy(): void;
};

export type Cell3DMountOptions = {
  theme?: Cell3DTheme;
  /** Replaces the cell / robot name in the top-left chip. */
  title?: string;
  options?: Cell3DOptions;
  view?: Cell3DViewName;
  onEvent?: (e: Cell3DEvent) => void;
};
