// Ready-made models for the 3D scene, built from primitive shapes (docs/cell-package.md §3.4), so
// they need no mesh file: a rotary table, simple workpieces, and a welding torch for a tool. The
// item keeps its sizes in `model`; `shapes` and `moving` are what they work out to, and all the
// viewer reads. Pure data: no React and no three.js.

import type { CellFixture, CellMoving, CellShape, CellTransform, RGB, RobotDef } from "./cellTypes";
import { apply, transformMatrix } from "./kinematics";

export type SceneModelType = "box" | "tube" | "pipe" | "bar" | "turntable";
export type SceneModel = { type: SceneModelType } & Record<string, number | string>;

type Field = { key: string; label: string; value: number; min: number };
type ModelInfo = { label: string; description: string; fields: Field[] };

export const SCENE_MODELS: Record<SceneModelType, ModelInfo> = {
  box: { label: "Box", description: "A block, table or stand", fields: [
    { key: "x", label: "Width X", value: 40, min: 1 }, { key: "y", label: "Width Y", value: 40, min: 1 }, { key: "z", label: "Height", value: 40, min: 1 }] },
  tube: { label: "Square tube", description: "Open at both ends", fields: [
    { key: "x", label: "Width X", value: 40, min: 2 }, { key: "y", label: "Width Y", value: 40, min: 2 }, { key: "z", label: "Length", value: 120, min: 1 }, { key: "wall", label: "Wall", value: 3, min: 0.5 }] },
  pipe: { label: "Pipe", description: "A round tube, open at both ends", fields: [
    { key: "d", label: "Diameter", value: 50, min: 2 }, { key: "z", label: "Length", value: 120, min: 1 }, { key: "wall", label: "Wall", value: 3, min: 0.5 }] },
  bar: { label: "Round bar", description: "A solid cylinder or disc", fields: [
    { key: "d", label: "Diameter", value: 40, min: 1 }, { key: "z", label: "Height", value: 60, min: 1 }] },
  turntable: { label: "Rotary table", description: "Turns with an axis, and the parts on it turn too", fields: [
    { key: "d", label: "Diameter", value: 160, min: 20 }, { key: "z", label: "Height", value: 60, min: 15 }] },
};

export const PROP_MODELS: SceneModelType[] = ["turntable", "box", "tube", "pipe", "bar"];
export const PART_MODELS: SceneModelType[] = ["box", "tube", "pipe", "bar"];

export const newModel = (type: SceneModelType): SceneModel =>
  ({ type, ...Object.fromEntries(SCENE_MODELS[type].fields.map(f => [f.key, f.value])) });

const size = (m: SceneModel, key: string): number => {
  const f = SCENE_MODELS[m.type].fields.find(x => x.key === key);
  const v = Number(m[key]);
  return Math.max(f?.min ?? 0, Number.isFinite(v) ? v : f?.value ?? 0);
};

/** What turns a rotary table: a status field, and which way. */
export type TurnDrive = { field: string; reverse?: boolean };
/** Joint 4 while it is an axis of its own, in degrees (added to the status by useCell3DFeed). */
export const JOINT4_FIELD = "separateJoint4Angle";
export const auxField = (deviceId: string, axis: number) => `auxAxes.${deviceId}:${axis}`;

const IRON: RGB = [128, 133, 138], IRON_DARK: RGB = [84, 88, 94], SLOT: RGB = [46, 49, 54], MOTOR: RGB = [40, 42, 47], COUPLING: RGB = [232, 143, 28];

/** The shapes (and moving parts) of a model. Its origin is the middle of its underside. */
export function buildModel(m: SceneModel, color: RGB, drive?: TurnDrive | null): Pick<CellFixture, "shapes" | "moving"> {
  const z = size(m, "z");
  switch (m.type) {
    case "box": {
      const x = size(m, "x") / 2, y = size(m, "y") / 2;
      return { shapes: [{ type: "box", min: [-x, -y, 0], max: [x, y, z], color }] };
    }
    case "tube": {
      const x = size(m, "x") / 2, y = size(m, "y") / 2;
      return { shapes: [{ type: "box", min: [-x, -y, 0], max: [x, y, z], wall: Math.min(size(m, "wall"), x * 0.95, y * 0.95), color }] };
    }
    case "pipe":
      return { shapes: [{ type: "cylinder", center: [0, 0], radius: size(m, "d") / 2, z: [0, z], wall: Math.min(size(m, "wall"), size(m, "d") * 0.475), color }] };
    case "bar":
      return { shapes: [{ type: "cylinder", center: [0, 0], radius: size(m, "d") / 2, z: [0, z], color }] };
    case "turntable": return turntable(size(m, "d"), z, drive);
  }
}

function turntable(d: number, h: number, drive?: TurnDrive | null): Pick<CellFixture, "shapes" | "moving"> {
  const r = d / 2, plate = Math.min(h * 0.34, d * 0.12), base = h - plate, motor = Math.min(base * 0.8, d * 0.26) / 2;
  const shapes: CellShape[] = [
    { type: "box", min: [-r * 0.92, -r * 0.92, 0], max: [r * 0.92, r * 0.92, base * 0.45], color: IRON_DARK },
    { type: "cylinder", center: [0, 0], radius: r * 0.8, z: [base * 0.45, base - 1], color: IRON },
    // The worm drive and its motor, out of the side.
    { type: "cylinder", center: [0, 0], radius: motor * 0.55, z: [r * 0.7, r * 1.25], color: IRON, transform: { z: base / 2, ry: 90 } },
    { type: "cylinder", center: [0, 0], radius: motor * 0.75, z: [r * 1.25, r * 1.42], color: COUPLING, transform: { z: base / 2, ry: 90 } },
    { type: "box", min: [r * 1.42, -motor, base / 2 - motor], max: [r * 1.42 + motor * 2.2, motor, base / 2 + motor], color: MOTOR },
  ];
  const top: CellShape[] = [{ type: "cylinder", center: [0, 0], radius: r, z: [base, h - 0.4], color: IRON }];
  // Rings and T-slots on the face; one slot is short, so the turning can be followed.
  for (const k of [0.36, 0.6, 0.84]) top.push({ type: "cylinder", center: [0, 0], radius: r * k, z: [h - 0.4, h], wall: Math.max(0.6, r * 0.012), color: IRON_DARK });
  const w = Math.max(3, d * 0.05) / 2;
  for (const a of [0, 120, 240]) top.push({ type: "box", min: [r * (a ? 0.42 : 0.66), -w, h - 0.5], max: [r * 0.99, w, h + 0.05], color: SLOT, transform: { rz: a } });
  const moving: CellMoving = {
    shapes: top,
    rotate: { axis: [0, 0, 1], degrees: 1 },
    mount: [0, 0, h],
    ...(drive?.field ? { drive: { field: drive.field, scale: drive.reverse ? -1 : 1 } } : {}),
  };
  return { shapes, moving: [moving] };
}

/** The moving part of an item that parts can sit on (a rotary table's top). */
export const platformOf = (f: CellFixture): CellMoving | undefined => f.moving?.find(m => !!m.mount && !!m.rotate);

export function turnDriveOf(f: CellFixture): TurnDrive | null {
  const d = platformOf(f)?.drive;
  return d?.field ? { field: d.field, reverse: (d.scale ?? 1) < 0 } : null;
}

/** An item's model, read back from a plain box that was made before models. */
export function modelOf(f: CellFixture): SceneModel | null {
  if (f.model && typeof f.model.type === "string" && f.model.type in SCENE_MODELS) return f.model as SceneModel;
  const s = f.shapes?.length === 1 && !f.meshes?.length && !f.moving?.length ? f.shapes[0] : null;
  if (s?.type !== "box" || s.wall || s.min[2] !== 0 || s.min[0] !== -s.max[0] || s.min[1] !== -s.max[1]) return null;
  return { type: "box", x: s.max[0] * 2, y: s.max[1] * 2, z: s.max[2] };
}

export function withModel(f: CellFixture, model: SceneModel, color: RGB, drive: TurnDrive | null = turnDriveOf(f)): CellFixture {
  return { ...f, model, moving: undefined, ...buildModel(model, f.shapes?.[0]?.color && model.type !== "turntable" ? f.shapes[0].color : color, drive) };
}

// ── a welding torch on the flange ────────────────────────────────────────────

export type TorchModel = { type: "torch"; angle: number; length: number };
export const NEW_TORCH: TorchModel = { type: "torch", angle: 45, length: 90 };

const NECK = 34, NOZZLE = 52, STICKOUT = 12;
const BLACK: RGB = [34, 36, 41], STEEL: RGB = [176, 180, 186], BRASS: RGB = [196, 160, 92], COPPER: RGB = [190, 112, 70];

/** The torch in its own frame: the flange face at the origin, +Z away from the robot, bent towards +Y. */
export function torchShapes({ angle, length }: TorchModel): CellShape[] {
  const bend: CellTransform = { z: length, rx: -angle };
  return [
    { type: "cylinder", center: [0, 0], radius: 20, z: [0, 6], color: STEEL },
    { type: "box", min: [-13, -13, 6], max: [13, 13, Math.min(34, length)], color: BLACK },
    { type: "cylinder", center: [0, 0], radius: 9, z: [6, length], color: BLACK },
    { type: "sphere", center: [0, 0, length], radius: 9, color: BLACK },
    { type: "cylinder", center: [0, 0], radius: 7.5, z: [0, NECK], color: BLACK, transform: bend },
    { type: "cylinder", center: [0, 0], radius: 10.5, z: [NECK - 6, NECK], color: BLACK, transform: bend },
    { type: "cylinder", center: [0, 0], radius: 10, radius2: 7.5, z: [NECK, NECK + NOZZLE], color: BRASS, transform: bend },
    { type: "cylinder", center: [0, 0], radius: 3, z: [NECK + NOZZLE, NECK + NOZZLE + 3], color: COPPER, transform: bend },
    { type: "cylinder", center: [0, 0], radius: 0.6, z: [NECK + NOZZLE + 3, NECK + NOZZLE + STICKOUT], color: COPPER, transform: bend },
  ];
}

/** Where a tool's model mounts: the face of the flange link, looking away from the robot. */
export function flangeMount(robot: RobotDef | null | undefined): CellTransform {
  const link = robot?.links.find(l => l.name === robot.flange);
  let at: CellTransform | null = null;
  for (const s of link?.shapes ?? [])
    if (s.type === "cylinder" && (at === null || s.z[0] < (at.z ?? 0))) at = { x: s.center[0], y: s.center[1], z: s.z[0], rx: 180, ry: 0, rz: 0 };
  return at ?? { x: 58.5, y: -319.8, z: 311.1, rx: 180, ry: 0, rz: 0 };
}

/**
 * The TCP offset that puts the TCP on the end of the wire. The controller's tool frame lies a quarter
 * turn off the zero-pose base frame and has Y the other way (kinematics.ts toolOffsetMatrix): a step
 * (dx, dy, dz) from the flange there is the offset (−dy, −dx, dz).
 */
export function torchTcp(torch: TorchModel, mount: CellTransform, robot: RobotDef | null | undefined): { x: number; y: number; z: number } {
  const a = (torch.angle * Math.PI) / 180, n = NECK + NOZZLE + STICKOUT;
  const tip = apply(transformMatrix(mount), [0, Math.sin(a) * n, torch.length + Math.cos(a) * n]);
  const face = flangeMount(robot);
  const r = (v: number) => Math.round(v * 100) / 100 + 0;
  return { x: r(-(tip[1] - (face.y ?? 0))), y: r(-(tip[0] - (face.x ?? 0))), z: r(tip[2] - (face.z ?? 0)) };
}
