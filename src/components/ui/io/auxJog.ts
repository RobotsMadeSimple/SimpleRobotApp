import { AuxAxisChannelState, auxStepsPerUnit } from "@/src/models/robotModels";

// Speeds and distances for moving an auxiliary axis by hand, shared by the axis cards and the
// gamepad.

export const AUX_JOG_VELOCITY = 800;
export const AUX_JOG_ACCEL    = 3200;
export const AUX_JOG_DECEL    = 5000;
// Ceiling on any step rate we ask of the Uno. Its software step loop tops out around 10 kHz;
// above that the firmware's velocity bookkeeping runs ahead of the pulses it can actually emit,
// so a soft-stop computes a braking distance for a speed the motor never reached and the axis
// keeps stepping long after release.
export const AUX_MAX_STEP_HZ  = 10000;
export const clampStepHz = (hz: number) => Math.max(1, Math.min(AUX_MAX_STEP_HZ, Math.round(hz)));

/** The configured action distance converted to motor steps.
 *  Physical (typed) axes convert distance→steps via auxStepsPerUnit; untyped
 *  axes treat actionDistance as raw steps. */
export function actionSteps(axis: AuxAxisChannelState): number {
  const spu = auxStepsPerUnit(axis);
  return axis.axisType && spu > 0
    ? Math.round((axis.actionDistance || 0) * spu)
    : Math.round(axis.actionDistance || 0);
}

/** The configured action velocity as motor steps/s. actionVelocity is in the axis unit/s
 *  (mm/s Linear, deg/s Rotary — as the aux-axis settings label it); untyped axes treat it as
 *  raw steps/s. Unset falls back to 800 steps/s. */
export function actionStepsPerSec(axis: AuxAxisChannelState): number {
  if (!(axis.actionVelocity > 0)) return 800;
  const spu = auxStepsPerUnit(axis);
  return axis.axisType && spu > 0
    ? Math.max(1, Math.round(axis.actionVelocity * spu))
    : Math.round(axis.actionVelocity);
}

/** Jaw gap limits and speeds of a gripper axis. */
export function gripperGeom(axis: AuxAxisChannelState) {
  const spm    = auxStepsPerUnit(axis);            // steps per mm of jaw gap
  const open   = axis.gripperOpenMm   || 0;
  const closed = axis.gripperClosedMm || 0;
  const stroke = Math.abs(open - closed);
  // Per-direction speed (mm/s) derived from the full-stroke time; fall back to
  // actionVelocity, then a gentle default. Accel 0 = let the move use its default.
  const fallbackVel = (axis.actionVelocity || 0) > 0 ? axis.actionVelocity : 20;
  const openVel  = (axis.gripperOpenTimeSec  || 0) > 0 && stroke > 0 ? stroke / axis.gripperOpenTimeSec  : fallbackVel;
  const closeVel = (axis.gripperCloseTimeSec || 0) > 0 && stroke > 0 ? stroke / axis.gripperCloseTimeSec : fallbackVel;
  const accel     = axis.gripperAccel || 0;
  const overTravel = axis.gripperOverTravelMm || 0;
  return { spm, open, closed, stroke, openVel, closeVel, accel, overTravel, ok: spm > 0 && open !== closed };
}

/** Speed (steps/s) and ramps for holding a jog on this axis in one direction. A gripper uses its own
 *  open/close speed; other axes use the speed set for them. */
export function auxHoldJog(axis: AuxAxisChannelState, dir: 1 | -1) {
  if (axis.role === "Gripper") {
    const g = gripperGeom(axis);
    if (g.ok) {
      const ramp = g.accel > 0 ? Math.max(1, Math.round(g.accel * g.spm)) : 0;
      return {
        velocity: clampStepHz((dir > 0 ? g.openVel : g.closeVel) * g.spm),
        accel: ramp || AUX_JOG_ACCEL,
        decel: ramp || AUX_JOG_DECEL,
      };
    }
  }
  const velocity = clampStepHz(actionStepsPerSec(axis));
  // Fast axes brake harder than the default, so letting go stops them within a quarter second.
  return { velocity, accel: AUX_JOG_ACCEL, decel: Math.max(AUX_JOG_DECEL, velocity * 4) };
}
