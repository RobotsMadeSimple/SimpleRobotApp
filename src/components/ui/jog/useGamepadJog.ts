import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";

import { GAMEPAD_BUTTONS, type GamepadButton } from "@/src/services/gamepadMapping";
import { acquireGamepad, appHasFocus, gamepadSupported, readGamepad } from "./gamepadSource";

/**
 * Reads a connected Xbox-style gamepad once per frame and turns it into jog input and button events.
 *
 * The sticks feed the SAME analog path the on-screen joystick uses in JogPad, so the controller's jog
 * profiler, heartbeat (watchdog refresh) and stop-on-release all apply unchanged:
 *   - left stick  → X/Y   (onXY, same vx/vy convention as the screen joystick: right = +, down = +)
 *   - right stick → Z     (onZ, screen-down convention; up = +Z after JogPad inverts)
 * The buttons go to useGamepadActions, which runs whatever the user picked for them.
 *
 * Nothing that was already held can start anything: when jogging becomes possible (the page opens, a
 * program ends, the app comes back, the jog mode changes, another controller takes over) a stick has
 * to return to the middle and a button has to be let go first. Everything held is released when
 * jogging stops being possible, the pad disconnects, the app or window loses focus, or on unmount.
 */
const DEADZONE = 0.16;
/** Triggers: where a pull starts to count, and where it counts as a press (and as let go again). */
const TRIGGER_MIN = 0.08;
const PRESS_AT = 0.5;
const LET_GO_AT = 0.35;

const TRIGGERS: ReadonlySet<GamepadButton> = new Set<GamepadButton>(["lt", "rt"]);

/** Ramp from 0 at the dead-zone edge to 1 at full deflection, keeping the sign. */
function curve(a: number, deadzone = DEADZONE): number {
  const m = Math.abs(a);
  if (m < deadzone) return 0;
  return Math.sign(a) * Math.min(1, (m - deadzone) / (1 - deadzone));
}

type GamepadJogOpts = {
  /** Only read the pad while true (screen focused, mapping loaded). */
  listening: boolean;
  /** Asked every frame: may the gamepad move things right now? */
  isActive: () => boolean;
  /** A change (jog mode, mapping) releases everything held. */
  epoch: unknown;
  onXY: (vx: number, vy: number) => void;
  onXYRelease: () => void;
  onZ: (vy: number) => void;
  onZRelease: () => void;
  /** Reported whether or not jogging is possible, so Stop always gets through. */
  onButtonDown: (button: GamepadButton) => void;
  onButtonUp: (button: GamepadButton) => void;
  /** Trigger travel 0..1, only while active and only when it changes. */
  onTrigger: (button: GamepadButton, value: number) => void;
  /** Let go of everything the buttons hold. */
  onReleaseAll: () => void;
};

export function useGamepadJog(opts: GamepadJogOpts) {
  // Keep the latest callbacks without restarting the rAF loop every render.
  const ref = useRef(opts);
  useEffect(() => { ref.current = opts; });

  useEffect(() => {
    if (!opts.listening || !gamepadSupported) return;
    const release = acquireGamepad();

    const raf: (cb: () => void) => number =
      typeof requestAnimationFrame === "function" ? requestAnimationFrame : (cb) => setTimeout(cb, 16) as unknown as number;
    const cancel: (h: number) => void =
      typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : clearTimeout;

    let handle = 0;
    let suspended = Platform.OS === "web" ? !appHasFocus() : false;
    let padId: string | null = null;
    let active = false;
    let epoch = ref.current.epoch;
    let xyActive = false, zActive = false;
    let xyArmed = false, zArmed = false;
    const down = new Set<GamepadButton>();
    /** Held since before it could mean anything: ignored until let go. */
    const blocked = new Set<GamepadButton>();
    const travel = new Map<GamepadButton, number>();

    const releaseAll = () => {
      const o = ref.current;
      if (xyActive) { xyActive = false; o.onXYRelease(); }
      if (zActive)  { zActive = false;  o.onZRelease(); }
      travel.clear();
      o.onReleaseAll();
      for (const b of down) blocked.add(b);
      down.clear();
      xyArmed = zArmed = false;
    };
    const forgetPad = () => {
      releaseAll();
      padId = null;
    };

    const loop = () => {
      handle = raf(loop);
      if (suspended) {
        if (!appHasFocus() || (Platform.OS !== "web" && AppState.currentState !== "active")) return;
        suspended = false;
      }
      const gp = readGamepad();
      if (!gp) { if (padId != null) forgetPad(); return; }

      const o = ref.current;
      if (gp.id !== padId) {
        // First sight of this pad: whatever is held on it now doesn't count.
        if (padId != null) releaseAll();
        padId = gp.id;
        blocked.clear();
        GAMEPAD_BUTTONS.forEach((b, i) => { if ((gp.values[i] ?? 0) > TRIGGER_MIN) blocked.add(b); });
        active = false;
      }
      const nowActive = o.isActive();
      if (nowActive !== active || o.epoch !== epoch) {
        releaseAll();
        active = nowActive;
        epoch = o.epoch;
      }

      // Buttons first, so a Stop is out before this frame's jog.
      for (let i = 0; i < GAMEPAD_BUTTONS.length; i++) {
        const b = GAMEPAD_BUTTONS[i], v = gp.values[i] ?? 0, trigger = TRIGGERS.has(b);
        if (blocked.has(b)) {
          if (v <= (trigger ? TRIGGER_MIN : LET_GO_AT)) blocked.delete(b);
          continue;
        }
        if (trigger && active) {
          const t = curve(v, TRIGGER_MIN);
          if (t !== (travel.get(b) ?? 0)) { travel.set(b, t); o.onTrigger(b, t); }
        }
        if (!down.has(b) && v >= PRESS_AT) { down.add(b); o.onButtonDown(b); }
        else if (down.has(b) && v < LET_GO_AT) { down.delete(b); o.onButtonUp(b); }
      }

      const lx = curve(gp.axes[0] ?? 0), ly = curve(gp.axes[1] ?? 0); // left stick
      const rz = curve(gp.axes[3] ?? 0);                              // right stick, vertical
      if (lx === 0 && ly === 0) {
        xyArmed = true;
        if (xyActive) { xyActive = false; o.onXYRelease(); }
      } else if (active && xyArmed) { xyActive = true; o.onXY(lx, ly); }
      if (rz === 0) {
        zArmed = true;
        if (zActive) { zActive = false; o.onZRelease(); }
      } else if (active && zArmed) { zActive = true; o.onZ(rz); }
    };
    handle = raf(loop);

    // Frames stop while the app is hidden, so letting go can't wait for the next one.
    const suspend = () => { if (!suspended) { suspended = true; forgetPad(); } };
    const appSub = AppState.addEventListener("change", s => { if (s !== "active") suspend(); });
    const web = Platform.OS === "web" && typeof window !== "undefined";
    // Focus moving into an embedded view of this page also blurs the window; that isn't leaving.
    const onBlur = () => { setTimeout(() => { if (!appHasFocus()) suspend(); }, 0); };
    if (web) {
      window.addEventListener("blur", onBlur);
      window.addEventListener("pagehide", suspend);
      document.addEventListener("visibilitychange", onBlur);
    }

    return () => {
      cancel(handle);
      appSub.remove();
      if (web) {
        window.removeEventListener("blur", onBlur);
        window.removeEventListener("pagehide", suspend);
        document.removeEventListener("visibilitychange", onBlur);
      }
      forgetPad();
      release();
    };
  }, [opts.listening]);
}
