import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

/**
 * What each gamepad button does while jogging, saved on this device. Actions point at programs,
 * points, outputs and axes by their stable ids; `label` is only the name to show when the target
 * can't be found any more.
 */

/** Buttons in Web Gamepad API order, so the array position is the button's index. */
export const GAMEPAD_BUTTONS = [
  "a", "b", "x", "y", "lb", "rb", "lt", "rt",
  "back", "start", "l3", "r3", "up", "down", "left", "right",
] as const;
export type GamepadButton = (typeof GAMEPAD_BUTTONS)[number];

export const JOG_SPEED_KEYS = ["0.1mm", "1mm", "10mm", "Slow", "Normal", "Fast"] as const;
export type JogSpeedKey = (typeof JOG_SPEED_KEYS)[number];

export type JogAxisKey = "x" | "y" | "z" | "rz";

export type GamepadOutputTarget =
  | { kind: "board"; output: number }
  | { kind: "relay"; relay: number }
  | { kind: "pin"; deviceId: string; pin: number };

export type GamepadAction =
  | { type: "none" }
  | { type: "stop" }
  | { type: "pause" }
  | { type: "jog"; axis: JogAxisKey; dir: 1 | -1 }
  | { type: "speedStep"; dir: 1 | -1 }
  | { type: "speedNext" }
  | { type: "speedSet"; speed: JogSpeedKey }
  | { type: "modeSwitch" }
  | { type: "modeSet"; mode: "XYZ" | "Tool" }
  | { type: "auxJog"; deviceId: string; axis: number; dir: 1 | -1; label?: string }
  | { type: "gripper"; deviceId: string; axis: number; to: "open" | "close" | "toggle"; label?: string }
  | { type: "output"; target: GamepadOutputTarget; how: "toggle" | "hold" | "on" | "off"; label?: string }
  | { type: "program"; programId: string; label?: string }
  | { type: "home" }
  | { type: "goToPoint"; pointId: string; move: "MoveL" | "MoveJ"; label?: string }
  | { type: "savePoint" }
  | { type: "updatePoint"; pointId: string; label?: string };

export type GamepadMapping = Record<GamepadButton, GamepadAction>;

const NONE: GamepadAction = { type: "none" };

/** Bumpers rotate, everything else is free: how the gamepad worked before it could be set up. */
export const DEFAULT_GAMEPAD_MAPPING: GamepadMapping = {
  a: NONE, b: NONE, x: NONE, y: NONE,
  lb: { type: "jog", axis: "rz", dir: 1 },
  rb: { type: "jog", axis: "rz", dir: -1 },
  lt: NONE, rt: NONE, back: NONE, start: NONE, l3: NONE, r3: NONE,
  up: NONE, down: NONE, left: NONE, right: NONE,
};

const KEY = "gamepad.mapping.v1";

const str = (v: unknown): v is string => typeof v === "string" && v !== "";
const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const dir = (v: unknown) => v === 1 || v === -1;
const oneOf = (v: unknown, list: readonly string[]) => typeof v === "string" && list.includes(v);

/** Stored data comes back only if it is an action this version knows, complete with its target. */
function isAction(v: unknown): v is GamepadAction {
  if (!v || typeof v !== "object") return false;
  const a = v as Record<string, unknown>;
  switch (a.type) {
    case "none": case "stop": case "pause": case "speedNext": case "modeSwitch": case "home": case "savePoint":
      return true;
    case "jog":         return oneOf(a.axis, ["x", "y", "z", "rz"]) && dir(a.dir);
    case "speedStep":   return dir(a.dir);
    case "speedSet":    return oneOf(a.speed, JOG_SPEED_KEYS);
    case "modeSet":     return oneOf(a.mode, ["XYZ", "Tool"]);
    case "auxJog":      return str(a.deviceId) && int(a.axis) && dir(a.dir);
    case "gripper":     return str(a.deviceId) && int(a.axis) && oneOf(a.to, ["open", "close", "toggle"]);
    case "program":     return str(a.programId);
    case "goToPoint":   return str(a.pointId) && oneOf(a.move, ["MoveL", "MoveJ"]);
    case "updatePoint": return str(a.pointId);
    case "output": {
      const t = a.target as Record<string, unknown> | undefined;
      const target = t?.kind === "board" ? int(t.output) : t?.kind === "relay" ? int(t.relay)
        : t?.kind === "pin" ? str(t.deviceId) && int(t.pin) : false;
      return target && oneOf(a.how, ["toggle", "hold", "on", "off"]);
    }
    default: return false;
  }
}

/** null until it has been read from storage: no button does anything before that. */
let current: GamepadMapping | null = null;
const listeners = new Set<() => void>();

function publish(next: GamepadMapping) {
  current = next;
  listeners.forEach(l => l());
}

AsyncStorage.getItem(KEY).then(raw => {
  if (current) return; // changed before the read came back
  const saved = raw ? JSON.parse(raw) : {};
  const next = { ...DEFAULT_GAMEPAD_MAPPING };
  // An unreadable entry becomes "nothing" rather than the default, so a button never moves
  // something its owner didn't choose.
  for (const b of GAMEPAD_BUTTONS) if (saved?.[b] !== undefined) next[b] = isAction(saved[b]) ? saved[b] : NONE;
  publish(next);
}).catch(() => { if (!current) publish({ ...DEFAULT_GAMEPAD_MAPPING }); });

function save(next: GamepadMapping) {
  publish(next);
  AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
}

export function setGamepadAction(button: GamepadButton, action: GamepadAction) {
  save({ ...(current ?? DEFAULT_GAMEPAD_MAPPING), [button]: action });
}

export function resetGamepadMapping() {
  save({ ...DEFAULT_GAMEPAD_MAPPING });
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const get = () => current;

/** The saved mapping, or null while it is being read. */
export function useGamepadMapping(): GamepadMapping | null {
  return useSyncExternalStore(subscribe, get, get);
}
