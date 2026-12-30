// The cell package data contract (SimpleRobotController docs/cell-package.md). Types only — safe
// to import from the WebView bundle.
//
// All geometry is in the robot's base frame at its zero pose, in mm: Z up, the J1 axis through the
// origin. For ASTRO that frame is the controller's *operator* frame (operator Y = −math Y), so
// points, locals and the reported TCP (x, y, z, rz) drop straight into it.

export type Vec3 = [number, number, number];
export type RGB = [number, number, number];

/** A shape / mesh tag for an adjustable axis (§3.1): "stretch" moves the far face, "end" translates. */
export type CellAdjust = { id: string; role: "stretch" | "end" };

export type CellBox = {
  type: "box";
  min: Vec3;
  max: Vec3;
  /** Wall thickness: a rectangular tube along Z, open at both ends. */
  wall?: number;
  /** Turns / moves the shape after it is placed (about its item's origin). */
  transform?: CellTransform;
  color?: RGB;
  name?: string;
  adjust?: CellAdjust;
};

export type CellCylinder = {
  type: "cylinder";
  center: [number, number];
  radius: number;
  /** The radius at the z[1] end, when it differs: a cone. */
  radius2?: number;
  z: [number, number];
  /** Wall thickness: a pipe, open at both ends. */
  wall?: number;
  transform?: CellTransform;
  color?: RGB;
  name?: string;
  adjust?: CellAdjust;
};

export type CellSphere = { type: "sphere"; center: Vec3; radius: number; color?: RGB; name?: string; transform?: CellTransform };

export type CellShape = CellBox | CellCylinder | CellSphere;

/** A GLB file inside the package (raw mm, Z up, no node transforms). */
export type CellMeshRef = { mesh: string; color?: RGB; adjust?: CellAdjust };

/**
 * A rigid placement (mm + R = Rz·Ry·Rx degrees, the controller pose convention). Applied to a tool
 * (its mount on the flange, in the base frame at the zero pose) or a fixture (its placement in the
 * base frame). Absent / all-zero = identity. Lets the scene editor move a model without re-exporting
 * its GLB, so meshes stay authored at their own clean origin.
 */
export type CellTransform = { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number };

export type RobotJointValue = { field?: string; scale?: number; zero?: number };

export type RobotJoint = {
  name: string;
  type: "revolute" | "prismatic";
  parent: string;
  child: string;
  origin?: Vec3;
  axis: Vec3;
  value?: RobotJointValue;
};

export type RobotLink = {
  name: string;
  color?: RGB;
  shapes?: CellShape[];
  meshes?: CellMeshRef[];
};

export type RobotAdjustable = { id: string; setting: string; nominal: number; direction: Vec3 };

export type RobotDef = {
  name?: string;
  flange?: string;
  joints: RobotJoint[];
  links: RobotLink[];
  adjustable?: RobotAdjustable[];
};

export type CellMoving = {
  meshes?: CellMeshRef[];
  shapes?: CellShape[];
  /**
   * Animate a node *inside* the parent model's own GLB, in place, instead of loading separate
   * `meshes`/`shapes`. Its motion rides on top of the node's authored rest transform, so one GLB
   * can hold several independently-driven parts (e.g. a gripper's two fingers). The node name is
   * the glTF node name; `mesh` disambiguates when the parent lists several GLBs.
   */
  node?: string;
  mesh?: string;
  /**
   * How far the part has moved, from a status field (`field` may be a dotted path, e.g.
   * `auxAxes.AUX_STEPPER_001:2`, to reach a nested value like an aux-motor position):
   *  - binary: `on` given → 0 (home) when status[field] == on, else 1 (fully moved).
   *  - proportional: `min`/`max` given → the part follows the field continuously, p =
   *    clamp((value − min) / (max − min), 0, 1). For a position-driven mechanism (servo gripper,
   *    silo lift) bind to its aux position in mm with min/max set to the closed/open (or down/up) mm.
   *  - following: `scale` given → value × scale is the angle (deg) or distance (mm) itself, without
   *    limits: an axis that keeps turning. `degrees` / `travel` are not used.
   */
  drive?: { field: string; on?: number | boolean; min?: number; max?: number; scale?: number };
  slide?: { direction: Vec3; travel: number };
  rotate?: { axis: Vec3; origin?: Vec3; degrees: number };
  /**
   * Show this part only while the field is in range: `on` → status[field] == on; or `min`/`max` →
   * min ≤ value ≤ max (e.g. a held workpiece shown only when the jaws are around a part's width).
   */
  visible?: { field: string; on?: number | boolean; min?: number; max?: number };
  /** mm/s (slide) or deg/s (rotate) between states. */
  speed?: number;
  /** Parts can sit on this part (`on`) and move with it; this is where their origin goes. */
  mount?: Vec3;
};

export type CellTool = {
  id: string;
  name?: string;
  /** The controller tool id this model shows for (matched against GetStatus activeToolId). */
  controllerTool?: string;
  meshes?: CellMeshRef[];
  shapes?: CellShape[];
  moving?: CellMoving[];
  /** How the tool mounts on the flange (base frame, zero pose). Absent = at the flange origin. */
  transform?: CellTransform;
  /** false = hidden by the scene editor (kept in the package so it can be turned back on). */
  enabled?: boolean;
};

export type CellFixture = {
  id: string;
  name?: string;
  meshes?: CellMeshRef[];
  shapes?: CellShape[];
  /** Parts that animate from a status field, exactly like a tool's (e.g. a lift rising on an output). */
  moving?: CellMoving[];
  collision?: boolean;
  /** Where the fixture sits in the base frame. Absent = geometry's own origin. */
  transform?: CellTransform;
  /** false = hidden by the scene editor (kept in the package so it can be turned back on). */
  enabled?: boolean;
  /** The id of the fixture this one sits on: `transform` is then from the `mount` of its moving part. */
  on?: string;
  /** The sizes `shapes` was built from (sceneModels.ts), for the scene editor. Viewers ignore it. */
  model?: { type: string } & Record<string, number | string>;
};

export type CellDef = {
  format?: string;
  version?: number;
  id?: string | null;
  name?: string | null;
  robot?: RobotDef | null;
  tools?: CellTool[];
  fixtures?: CellFixture[];
  /**
   * Workpieces the robot manipulates — placed meshes/shapes like fixtures, but grouped separately in
   * the scene editor (and the targets of the move/rotate gizmo). Drawn identically to fixtures.
   */
  parts?: CellFixture[];
  /** GET /cells/active: the current value of every adjustable setting. */
  settings?: Record<string, number | null>;
};

/** A controller pose (point, local) in the base frame: mm + R = Rz·Ry·Rx degrees. */
export type CellPose = { id?: string; name?: string; x: number; y: number; z: number; rx?: number; ry?: number; rz?: number };
