// Checks src/components/space/localFit.ts: `npx tsx scripts/local-fit-check.mts`
import assert from "node:assert/strict";
import { eulerPose, apply } from "../src/components/ui/cell3d/kinematics";
import { fitLocal, inLocal } from "../src/components/space/localFit";

const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} vs ${b}`);

// Points placed in a known frame give that frame back.
for (const [rx, ry, rz] of [[0, 0, 0], [0, 0, 30], [0, 0, -135], [4, -7, 160], [-12, 3, 45], [0, 20, -90]]) {
  const f = { x: 210, y: -80, z: 45, rx, ry, rz };
  const m = eulerPose(f.x, f.y, f.z, rx, ry, rz);
  const at = (p: number[]) => { const [x, y, z] = apply(m, p); return { x, y, z }; };
  const r = fitLocal("3pt", { origin: at([0, 0, 0]), x: at([120, 0, 0]), y: at([35, 60, 0]) });
  assert.ok(r?.ok);
  for (const k of ["x", "y", "z", "rx", "ry", "rz"] as const) near(r.pose[k], f[k], `${rx}/${ry}/${rz} ${k}`);
  near(r.xLength!, 120, "x length"); near(r.yLength!, 60, "y length");
  const back = inLocal(r.pose, at([12, 34, -5]));
  near(back.x, 12, "back x"); near(back.y, 34, "back y"); near(back.z, -5, "back z");
}
// Two points: turned but level, even when the second point is higher.
const two = fitLocal("2pt", { origin: { x: 10, y: 10, z: 5 }, x: { x: 10, y: 110, z: 9 } });
assert.ok(two?.ok); assert.deepEqual(two.pose, { x: 10, y: 10, z: 5, rx: 0, ry: 0, rz: 90 });
assert.deepEqual(fitLocal("1pt", { origin: { x: 1, y: 2, z: 3 } }), { ok: true, pose: { x: 1, y: 2, z: 3, rx: 0, ry: 0, rz: 0 }, tilt: 0 });
// The Y point on the other side turns the frame over: the wizard warns about it.
const over = fitLocal("3pt", { origin: { x: 0, y: 0, z: 0 }, x: { x: 100, y: 0, z: 0 }, y: { x: 0, y: -100, z: 0 } });
assert.ok(over?.ok); near(over.tilt, 180, "upside down");
assert.equal(fitLocal("3pt", { origin: { x: 0, y: 0, z: 0 }, x: { x: 100, y: 0, z: 0 } }), null);
for (const y of [{ x: 200, y: 1, z: 0 }, { x: 0, y: 0, z: 0 }])
  assert.equal(fitLocal("3pt", { origin: { x: 0, y: 0, z: 0 }, x: { x: 100, y: 0, z: 0 }, y })?.ok, false);
assert.equal(fitLocal("2pt", { origin: { x: 0, y: 0, z: 0 }, x: { x: 1, y: 0, z: 80 } })?.ok, false);
console.log("all local fit checks passed");
