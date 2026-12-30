import { requireNativeModule } from "expo";

/**
 * JS wrapper for the `Gamepad` native module — native Android gamepad input (Xbox-style controllers)
 * surfaced in the same shape as the Web Gamepad API so `useGamepadJog` reads it the same way on web
 * and native.
 *
 * Native-only: on web/Electron/iOS (anywhere the module isn't linked) `nativeGamepadAvailable` is
 * false and every call no-ops / returns null, so the web Gamepad-API path stays in charge there.
 */
export type NativeGamepadState = {
  connected: boolean;
  /** [leftX, leftY, rightX, rightY, hatX, hatY] (Android AXIS_X/Y/Z/RZ/HAT_X/HAT_Y). */
  axes: number[];
  /** [A, B, X, Y, L1, R1, L2, R2, Back, Start, L3, R3, D-pad up, down, left, right]. A build made
   *  before the button mapping stops after R2 (its D-pad is on the hat axes only). */
  buttons: boolean[];
  /** The same buttons as 0..1, with the triggers analogue. Absent on that older build. */
  values?: number[];
};

type NativeGamepad = {
  startListening(): void;
  stopListening(): void;
  getState(): NativeGamepadState | null;
};

let native: NativeGamepad | null = null;
try {
  native = requireNativeModule<NativeGamepad>("Gamepad");
} catch {
  native = null; // not linked (web/Electron/iOS) — calls below no-op
}

/** Whether the native gamepad module is available on this build (true only on native Android). */
export const nativeGamepadAvailable = native != null;

/** Start capturing native gamepad input (hooks the Activity's input dispatch). Safe to call twice. */
export function startNativeGamepad(): void {
  try { native?.startListening(); } catch { /* unavailable */ }
}

/** Stop capturing and clear the state so a stale deflection can't keep the robot jogging. */
export function stopNativeGamepad(): void {
  try { native?.stopListening(); } catch { /* unavailable */ }
}

/** The latest native gamepad state, or null when unavailable. Polled by the jog loop each frame. */
export function getNativeGamepadState(): NativeGamepadState | null {
  try { return native?.getState() ?? null; } catch { return null; }
}
