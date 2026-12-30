// Works out a local frame from jogged positions (all in robot coordinates). The rotation is
// R = Rz·Ry·Rx in degrees, as the controller applies it (LocalFrame).

export type Vec3 = { x: number; y: number; z: number };
export type LocalPose = Vec3 & { rx: number; ry: number; rz: number };
export type LocalMethod = "1pt" | "2pt" | "3pt";
export type LocalPointKey = "origin" | "x" | "y";

export const methodPoints = (m: LocalMethod): LocalPointKey[] =>
  m === "1pt" ? ["origin"] : m === "2pt" ? ["origin", "x"] : ["origin", "x", "y"];

/** Points nearer than this cannot give a direction. */
export const MIN_DISTANCE = 5;

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const len = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
const unit = (a: Vec3): Vec3 => { const n = len(a); return { x: a.x / n, y: a.y / n, z: a.z / n }; };
const deg = (r: number) => { const v = (r * 180) / Math.PI; return Math.abs(v) < 1e-9 ? 0 : v; };

export type LocalFit =
  | { ok: true; pose: LocalPose; /** How far the surface is from level (degrees). */ tilt: number; /** From the origin to the X point, and from the X axis to the Y point (mm). */ xLength?: number; yLength?: number }
  | { ok: false; error: string; /** The point to teach again. */ point: LocalPointKey };

/**
 * 1pt: axes parallel to the robot's. 2pt: turned so X points at the second point, but kept level.
 * 3pt: X along the second point, and Y toward the third, so the frame also follows a tilted surface.
 */
export function fitLocal(method: LocalMethod, taught: Partial<Record<LocalPointKey, Vec3>>): LocalFit | null {
  const o = taught.origin;
  if (!o || methodPoints(method).some(k => !taught[k])) return null;
  const at = { x: o.x, y: o.y, z: o.z };
  if (method === "1pt") return { ok: true, pose: { ...at, rx: 0, ry: 0, rz: 0 }, tilt: 0 };

  const toX = sub(taught.x!, o);
  if (method === "2pt") {
    const flat = Math.hypot(toX.x, toX.y);
    if (flat < MIN_DISTANCE) return { ok: false, point: "x", error: "The X point is too close to the origin" };
    return { ok: true, pose: { ...at, rx: 0, ry: 0, rz: deg(Math.atan2(toX.y, toX.x)) }, tilt: 0, xLength: flat };
  }

  if (len(toX) < MIN_DISTANCE) return { ok: false, point: "x", error: "The X point is too close to the origin" };
  const x = unit(toX), normal = cross(x, sub(taught.y!, o));
  const yLength = len(normal); // the Y point's distance from the X axis
  if (yLength < MIN_DISTANCE) return { ok: false, point: "y", error: "The Y point is too close to the X axis" };
  const z = unit(normal), y = cross(z, x);
  return {
    ok: true, xLength: len(toX), yLength, tilt: deg(Math.acos(Math.max(-1, Math.min(1, z.z)))),
    pose: { ...at, rx: deg(Math.atan2(y.z, z.z)), ry: deg(Math.asin(Math.max(-1, Math.min(1, -x.z)))), rz: deg(Math.atan2(x.y, x.x)) },
  };
}

/** A robot position as the local shows it. */
export function inLocal(local: LocalPose, p: Vec3): Vec3 {
  const d = Math.PI / 180;
  const ca = Math.cos(local.rz * d), sa = Math.sin(local.rz * d), cb = Math.cos(local.ry * d), sb = Math.sin(local.ry * d), cg = Math.cos(local.rx * d), sg = Math.sin(local.rx * d);
  const v = sub(p, local);
  return {
    x: ca * cb * v.x + sa * cb * v.y - sb * v.z,
    y: (ca * sb * sg - sa * cg) * v.x + (sa * sb * sg + ca * cg) * v.y + cb * sg * v.z,
    z: (ca * sb * cg + sa * sg) * v.x + (sa * sb * cg - ca * sg) * v.y + cb * cg * v.z,
  };
}
