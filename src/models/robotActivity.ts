import { ProgramSummary, RobotStatus } from "./robotModels";

// A program is "running" while it is actively executing (not merely Ready/Stopped/Complete).
const RUNNING_STATES = new Set(["Running", "Starting", "Finishing", "Stopping"]);

export function robotIsRunningProgram(status: RobotStatus): boolean {
  return (status.programs ?? []).some(p => RUNNING_STATES.has(p.status));
}

/** The programs that are running and can move the robot: background programs skip every motion step. */
export function runningMainPrograms(status: RobotStatus): ProgramSummary[] {
  const background = new Set((status.backgroundPrograms ?? []).map(b => b.name));
  return (status.programs ?? []).filter(p => RUNNING_STATES.has(p.status) && !background.has(p.name));
}

/** Whether the homing sequence is under way. */
export function robotIsHoming(status: RobotStatus): boolean {
  return !!status.homingState && status.homingState !== "WaitingForStart";
}

/**
 * A short human phrase for why the robot is busy right now — moving, running a
 * program, or both — or null when it is idle. Used to warn before an action
 * (like switching the active tool/local) that could disrupt live motion.
 */
export function robotBusyReason(status: RobotStatus): string | null {
  const moving  = !!status.moving;
  const running = robotIsRunningProgram(status);
  if (moving && running) return "the robot is moving and a program is running";
  if (moving)  return "the robot is moving";
  if (running) return "a program is running";
  return null;
}

/**
 * The warning tail appended to a confirm message when the robot is busy, e.g.
 * " … ⚠️ Heads up — a program is running right now. Changing the active tool may affect it."
 * Empty string when the robot is idle.
 */
export function motionWarningSuffix(status: RobotStatus, noun: string): string {
  const reason = robotBusyReason(status);
  return reason ? `\n\n⚠️ Heads up — ${reason} right now. Changing the active ${noun} may affect it.` : "";
}
