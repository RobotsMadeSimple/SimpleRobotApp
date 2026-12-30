import { useEffect, useState } from "react";
import { Platform } from "react-native";

import { getNativeGamepadState, nativeGamepadAvailable, startNativeGamepad, stopNativeGamepad } from "@/modules/gamepad";
import { GAMEPAD_BUTTONS } from "@/src/services/gamepadMapping";

/**
 * Reads the connected gamepad the same way everywhere: the Web Gamepad API on web/Electron, the
 * native `Gamepad` module on Android.
 */
export type PadSnapshot = {
  /** Changes when a different controller takes over. */
  id: string;
  /** Left X, left Y, right X, right Y. */
  axes: ArrayLike<number>;
  /** 0..1 per button, in GAMEPAD_BUTTONS order (triggers are analogue). */
  values: number[];
};

const COUNT = GAMEPAD_BUTTONS.length;

const webNavigator: any = typeof navigator !== "undefined" ? navigator : null;
const webPads = webNavigator != null && typeof webNavigator.getGamepads === "function";

/** Whether this device can read a gamepad at all. */
export const gamepadSupported = webPads || nativeGamepadAvailable;

/** The first connected gamepad, or null. */
export function readGamepad(): PadSnapshot | null {
  if (webPads) {
    for (const p of webNavigator.getGamepads() || []) {
      if (!p || !p.connected) continue;
      const values = Array.from({ length: COUNT }, (_, i) => {
        const b = p.buttons?.[i];
        return b ? Math.max(Number(b.value) || 0, b.pressed && !b.value ? 1 : 0) : 0;
      });
      return { id: `${p.index}:${p.id}`, axes: p.axes || [], values };
    }
    return null;
  }
  const st = getNativeGamepadState();
  if (!st?.connected) return null;
  const values = Array.from({ length: COUNT }, (_, i) => st.values?.[i] ?? (st.buttons?.[i] ? 1 : 0));
  // A build without the D-pad buttons still reports it on the hat axes.
  if ((st.buttons?.length ?? 0) < COUNT) {
    const hatX = st.axes?.[4] ?? 0, hatY = st.axes?.[5] ?? 0;
    values[12] = hatY < -0.5 ? 1 : 0;
    values[13] = hatY > 0.5 ? 1 : 0;
    values[14] = hatX < -0.5 ? 1 : 0;
    values[15] = hatX > 0.5 ? 1 : 0;
  }
  return { id: "native", axes: st.axes || [], values };
}

// The native module has one listener; two screens can overlap while one replaces the other.
let users = 0;

/** Starts listening for input. Returns the matching stop. */
export function acquireGamepad(): () => void {
  if (webPads || !nativeGamepadAvailable) return () => {};
  if (users++ === 0) startNativeGamepad();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--users === 0) stopNativeGamepad();
  };
}

/** True while this app is what the user is looking at and using. */
export function appHasFocus(): boolean {
  if (Platform.OS !== "web" || typeof document === "undefined") return true;
  return document.visibilityState === "visible" && document.hasFocus();
}

/** Whether a gamepad is connected (checked once a second). */
export function useGamepadConnected(): boolean {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!gamepadSupported) return;
    const check = () => setConnected(readGamepad() != null);
    const first = setTimeout(check, 0);
    const timer = setInterval(check, 1000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, []);
  return connected;
}
