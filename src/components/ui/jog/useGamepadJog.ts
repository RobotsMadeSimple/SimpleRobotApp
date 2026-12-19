import { useEffect, useRef } from "react";

import { getNativeGamepadState, nativeGamepadAvailable, startNativeGamepad, stopNativeGamepad } from "@/modules/gamepad";

/**
 * Drive the robot jog from a connected Xbox-style gamepad. It feeds the SAME analog path the
 * on-screen joystick uses in JogPad, so the controller's jog profiler, heartbeat (watchdog refresh)
 * and stop-on-release all apply unchanged:
 *   - left stick  → X/Y   (onXY, same vx/vy convention as the screen joystick: right = +, down = +)
 *   - right stick → Z     (onZ, screen-down convention; up = +Z after JogPad inverts)
 *   - LB / RB bumpers → RZ rotation (onRzStart / onRzStop, like the joystick's corner bumpers)
 *
 * Two input sources, read the same way: the Web Gamepad API on web/Electron, and (since the web API
 * doesn't exist on React Native) the native `Gamepad` module on Android, which exposes the same
 * axes/buttons shape. The jog stops the moment a stick returns inside the dead zone or the pad
 * disconnects, and on unmount.
 */

/** A connected pad's live axes/buttons, in Web-Gamepad-API index order; null = no pad. */
type PadSnapshot = { axes: ArrayLike<number>; buttons: boolean[] } | null;

const DEADZONE = 0.16;

/** Ramp from 0 at the dead-zone edge to 1 at full deflection, keeping the sign. */
function curve(a: number): number {
  const m = Math.abs(a);
  if (m < DEADZONE) return 0;
  return Math.sign(a) * Math.min(1, (m - DEADZONE) / (1 - DEADZONE));
}

type GamepadJogOpts = {
  /** Only poll while true (e.g. cartesian jog modes, screen focused). */
  enabled: boolean;
  onXY: (vx: number, vy: number) => void;
  onXYRelease: () => void;
  onZ: (vy: number) => void;
  onZRelease: () => void;
  onRzStart: (dir: 1 | -1) => void;
  onRzStop: (dir: 1 | -1) => void;
};

export function useGamepadJog(opts: GamepadJogOpts) {
  // Keep the latest callbacks without restarting the rAF loop every render.
  const ref = useRef(opts);
  useEffect(() => { ref.current = opts; });

  useEffect(() => {
    if (!opts.enabled) return;
    const nav: any = typeof navigator !== "undefined" ? navigator : null;
    const webPads = nav && typeof nav.getGamepads === "function";
    // Web Gamepad API where it exists, else the native Android module. Neither → no-op.
    if (!webPads && !nativeGamepadAvailable) return;

    // Read the first connected pad into a common shape (Web-Gamepad-API index order), from whichever
    // source this platform has. Returns null when no pad is connected.
    const readPad: () => PadSnapshot = webPads
      ? () => {
          const pads = nav.getGamepads() || [];
          for (const p of pads) {
            if (p && p.connected) return { axes: p.axes || [], buttons: (p.buttons || []).map((b: any) => !!b?.pressed) };
          }
          return null;
        }
      : () => {
          const st = getNativeGamepadState();
          return st && st.connected ? { axes: st.axes || [], buttons: st.buttons || [] } : null;
        };

    if (!webPads) startNativeGamepad();

    const raf: (cb: FrameRequestCallback) => number =
      typeof requestAnimationFrame === "function" ? requestAnimationFrame : (cb) => setTimeout(() => cb(0), 16) as unknown as number;
    const cancel: (h: number) => void =
      typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : clearTimeout;

    let handle = 0;
    let xyActive = false, zActive = false, lbPrev = false, rbPrev = false;

    const releaseAll = () => {
      const o = ref.current;
      if (xyActive) { o.onXYRelease(); xyActive = false; }
      if (zActive)  { o.onZRelease();  zActive = false; }
      if (lbPrev)   { o.onRzStop(1);   lbPrev = false; }
      if (rbPrev)   { o.onRzStop(-1);  rbPrev = false; }
    };

    const loop = () => {
      const o = ref.current;
      const gp = readPad();

      if (gp) {
        const ax = gp.axes;
        const lx = curve(ax[0] ?? 0), ly = curve(ax[1] ?? 0); // left stick
        const rz = curve(ax[3] ?? 0);                         // right stick, vertical

        if (lx !== 0 || ly !== 0) { o.onXY(lx, ly); xyActive = true; }
        else if (xyActive) { o.onXYRelease(); xyActive = false; }

        if (rz !== 0) { o.onZ(rz); zActive = true; }
        else if (zActive) { o.onZRelease(); zActive = false; }

        const btn = gp.buttons;
        const lb = !!btn[4]; // LB
        const rb = !!btn[5]; // RB
        if (lb && !lbPrev) o.onRzStart(1);  else if (!lb && lbPrev) o.onRzStop(1);
        if (rb && !rbPrev) o.onRzStart(-1); else if (!rb && rbPrev) o.onRzStop(-1);
        lbPrev = lb; rbPrev = rb;
      } else {
        releaseAll();
      }
      handle = raf(loop);
    };

    handle = raf(loop);
    return () => {
      cancel(handle);
      releaseAll();
      if (!webPads) stopNativeGamepad();
    };
  }, [opts.enabled]);
}
