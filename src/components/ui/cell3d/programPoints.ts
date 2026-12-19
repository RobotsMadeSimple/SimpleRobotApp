import type { BuiltProgram, Grid, Point, ProgramStep, RobotStack } from "@/src/models/robotModels";
import { walkSteps } from "@/src/models/stepTree";

/**
 * The saved points a program refers to, by stable id, for the 3D view's point filter: move
 * targets and MoveC via points (by id, else the step's cached name), grid / stack base points,
 * and the same for every routine it calls (followed by routine id, once each).
 */
export function programPointIds(
  program: BuiltProgram | null,
  all: BuiltProgram[],
  points: Point[],
  grids: Grid[],
  stacks: RobotStack[],
): string[] {
  if (!program) return [];
  const byName = new Map<string, string>();
  for (const p of points) if (p.id && !byName.has(p.name)) byName.set(p.name, p.id);
  const known = new Set(points.map(p => p.id).filter(Boolean));
  const out = new Set<string>();
  const add = (id: string | undefined, name: string | undefined) => {
    const v = id && known.has(id) ? id : name ? byName.get(name) : undefined;
    if (v) out.add(v);
  };

  const seen = new Set<string>();
  const visit = (steps: ProgramStep[] | undefined) => {
    for (const { step } of walkSteps(steps)) {
      add(step.pointId, step.pointName);
      add(step.viaPointId, step.viaPointName);
      if (step.gridPoint?.gridId) add(undefined, grids.find(g => g.id === step.gridPoint!.gridId)?.basePointName);
      if (step.stackPoint?.stackId) add(undefined, stacks.find(s => s.id === step.stackPoint!.stackId)?.basePointName);
      if (step.type === "CallRoutine") {
        const r = all.find(p => (step.routineId ? p.id === step.routineId : p.name === step.routineName));
        const key = r?.id || r?.name;
        if (r && key && !seen.has(key)) { seen.add(key); visit(r.steps); }
      }
    }
  };
  seen.add(program.id || program.name);
  visit(program.steps);
  return [...out];
}

/**
 * A human label for a move step's target — for the monitor's POINT readout. Covers the targets the
 * controller's own `currentPointName` leaves blank: grid cells (grid name + the live row/col or
 * index), stack slots (stack name + the live index) and points-variable elements. `resolved` carries
 * the live index values the controller evaluated this tick (expression-driven moves, e.g. a loop
 * counter); when absent the step's literal indices are used. Returns null for a non-move / relative
 * move. Generic wording only — no project-specific text (it names whatever the grid/stack is called).
 */
export function describeMoveTarget(
  step: ProgramStep | undefined,
  grids: Grid[],
  stacks: RobotStack[],
  points: Point[],
  resolved?: { row?: number; col?: number; idx?: number } | null,
): string | null {
  if (!step) return null;
  const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);

  if (step.gridPoint) {
    const gp = step.gridPoint;
    const name = grids.find(g => g.id === gp.gridId)?.name || "Grid";
    if (gp.useGridIndex) {
      return `${name} · index ${resolved?.idx ?? num(gp.gridIndex, 0)}`;
    }
    const row = resolved?.row ?? num(gp.rowIndex, 0);
    const col = resolved?.col ?? num(gp.colIndex, 0);
    return `${name} · row ${row}, col ${col}`;
  }

  if (step.stackPoint) {
    const sp = step.stackPoint;
    const name = stacks.find(s => s.id === sp.stackId)?.name || "Stack";
    return `${name} · index ${resolved?.idx ?? num(sp.index, 0)}`;
  }

  if (step.varPointName) return `$${step.varPointName}[${step.varPointIndex ?? "0"}]`;
  if (step.pointNameExpr) return step.pointNameExpr;

  // Named point — a bonus for older controllers that don't report currentPointName; the live
  // controller value is preferred by the caller when it has one.
  const named = step.pointId ? (points.find(p => p.id === step.pointId)?.name ?? step.pointName) : step.pointName;
  return named || null;
}

/**
 * The saved point the robot is heading for while it moves: the running move step's point when it
 * names one, else a point within 0.5 mm of the reported target. Null when idle or unknown.
 */
export function movingToPointId(
  step: ProgramStep | undefined,
  status: { moving?: boolean; targetX?: number; targetY?: number; targetZ?: number } | undefined,
  points: Point[],
): string | null {
  if (!status?.moving) return null;
  if (step?.pointId && points.some(p => p.id === step.pointId)) return step.pointId;
  if (step?.pointName) {
    const p = points.find(q => q.name === step.pointName);
    if (p?.id) return p.id;
  }
  const { targetX, targetY, targetZ } = status;
  if (typeof targetX !== "number" || typeof targetY !== "number" || typeof targetZ !== "number") return null;
  const hit = points.find(p => Math.abs(p.x - targetX) < 0.5 && Math.abs(p.y - targetY) < 0.5 && Math.abs(p.z - targetZ) < 0.5);
  return hit?.id || null;
}
