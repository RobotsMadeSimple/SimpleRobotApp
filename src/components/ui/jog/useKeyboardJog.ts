import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";

import type { CartesianAxis } from "./CartesianJogPanel";

/**
 * Keyboard jogging on web (hold a key = hold a jog button). Keys match the on-screen pad:
 *   W / S  → the pad's up / down  (−X / +X)      A / D  → left / right (−Y / +Y)
 *   Q / E  → rotate left / right  (+RZ / −RZ)    Space  → up (+Z)      Shift → down (−Z)
 * Several keys at once combine (W+D = a diagonal). Feeds the same start/stop path as the buttons,
 * so the jog heartbeat / watchdog and stop-on-release apply. Ignored while typing in a field, with
 * Ctrl/Cmd/Alt held (browser shortcuts), and while the screen isn't focused; everything held is
 * released when the window loses focus or hides, or when `enabled` turns off.
 */
const KEYMAP: Record<string, [CartesianAxis, 1 | -1]> = {
  KeyW: ["x", -1], KeyS: ["x", 1],
  KeyA: ["y", -1], KeyD: ["y", 1],
  KeyQ: ["rz", 1], KeyE: ["rz", -1],
  Space: ["z", 1], ShiftLeft: ["z", -1], ShiftRight: ["z", -1],
};

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!el.isContentEditable;
}

export function useKeyboardJog({ enabled, onStart, onStop }: {
  enabled: boolean;
  onStart: (axis: CartesianAxis, dir: 1 | -1) => void;
  onStop: (axis: CartesianAxis, dir: 1 | -1) => void;
}) {
  const startRef = useRef(onStart);
  const stopRef = useRef(onStop);
  useEffect(() => { startRef.current = onStart; stopRef.current = onStop; });

  // Only the screen on top listens (a jog page left under another screen must not jog).
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));

  const active = Platform.OS === "web" && enabled && focused;
  useEffect(() => {
    if (!active || typeof window === "undefined") return;
    const held = new Map<string, [CartesianAxis, 1 | -1]>();
    const releaseAll = () => {
      for (const [axis, dir] of held.values()) stopRef.current(axis, dir);
      held.clear();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const m = KEYMAP[e.code];
      if (!m || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      e.preventDefault();                       // Space must not scroll / click the focused button
      if (e.repeat || held.has(e.code)) return; // hold = one continuous jog, not repeated starts
      held.set(e.code, m);
      startRef.current(m[0], m[1]);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const m = held.get(e.code);
      if (!m) return;
      held.delete(e.code);
      stopRef.current(m[0], m[1]);
    };
    const onHide = () => { if (document.visibilityState !== "visible") releaseAll(); };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", releaseAll);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", releaseAll);
      document.removeEventListener("visibilitychange", onHide);
      releaseAll();
    };
  }, [active]);

  return active;
}
