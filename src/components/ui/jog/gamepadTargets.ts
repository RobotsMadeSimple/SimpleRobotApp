import {
  Ban, Brackets, Cog, Gauge, Hand, House, MapPin, Move3d, OctagonX, Play, Repeat, Save, Zap,
} from "lucide-react-native";

import { auxRoleMeta } from "@/src/components/ui/io/auxRoles";
import { gripperGeom } from "@/src/components/ui/io/auxJog";
import { accents, colors } from "@/src/components/ui/kit";
import type { PickerGroup, PickerItem } from "@/src/components/ui/vision-editor/GroupedPickerModal";
import { motionBoardInfo } from "@/src/models/motionBoards";
import type {
  AuxAxisChannelState, AuxDeviceState, BuiltProgram, IoDeviceState, Point, UsbRelayState,
} from "@/src/models/robotModels";
import {
  JOG_SPEED_KEYS,
  type GamepadAction, type GamepadButton, type GamepadOutputTarget, type JogAxisKey, type JogSpeedKey,
} from "@/src/services/gamepadMapping";

/** How long a button is held before an action that starts motion or overwrites something runs. */
export const HOLD_MS = 800;

export const BUTTON_LABEL: Record<GamepadButton, string> = {
  a: "A button", b: "B button", x: "X button", y: "Y button",
  lb: "Left bumper", rb: "Right bumper", lt: "Left trigger", rt: "Right trigger",
  back: "Back", start: "Start", l3: "Left stick press", r3: "Right stick press",
  up: "D-pad up", down: "D-pad down", left: "D-pad left", right: "D-pad right",
};

/** Everything on the robot an action can point at. */
export type GamepadTargets = {
  connected: boolean;
  /** False until the axis list has arrived. */
  auxLoaded: boolean;
  programsLoaded: boolean;
  programs: BuiltProgram[];
  points: Point[];
  aux: AuxDeviceState[];
  ioDevices: IoDeviceState[];
  relay: UsbRelayState | null;
  motionDriver?: string | null;
  motionBoard?: string | null;
};

export function findAxis(aux: AuxDeviceState[], deviceId: string, axis: number): AuxAxisChannelState | null {
  return aux.find(d => d.deviceId === deviceId)?.axes.find(a => a.axisIndex === axis) ?? null;
}

const axisName = (a: AuxAxisChannelState) => a.name || `Axis ${a.axisIndex}`;

/** Two boards can use the same axis name, so the board is added when there is more than one. */
function axisLabel(t: GamepadTargets, d: AuxDeviceState, a: AuxAxisChannelState): string {
  return t.aux.length > 1 ? `${axisName(a)} (${d.deviceName || d.deviceId})` : axisName(a);
}

function outputs(t: GamepadTargets): { target: GamepadOutputTarget; label: string; where: string }[] {
  const board = motionBoardInfo(t.motionDriver, t.motionBoard);
  return [
    ...board.outputs.map(o => ({
      target: { kind: "board", output: o.n } as GamepadOutputTarget, label: o.label, where: board.shortName,
    })),
    ...(t.relay ? [1, 2, 3, 4].map(relay => ({
      target: { kind: "relay", relay } as GamepadOutputTarget,
      label: t.relay!.names?.[relay - 1] || `Relay ${relay}`, where: "Relay board",
    })) : []),
    ...t.ioDevices.flatMap(d => d.pins.filter(p => p.type === "Output").map(p => ({
      target: { kind: "pin", deviceId: d.id, pin: p.pin } as GamepadOutputTarget,
      label: p.name || `Pin ${p.pin}`, where: d.name,
    }))),
  ];
}

const sameOutput = (a: GamepadOutputTarget, b: GamepadOutputTarget) => JSON.stringify(a) === JSON.stringify(b);

function programKind(p: BuiltProgram): "background program" | "routine" | "program" {
  return p.isBackground ? "background program" : p.isRoutine ? "routine" : "program";
}

const JOG_LABEL: Record<JogAxisKey, string> = { x: "X", y: "Y", z: "Z", rz: "RZ" };
export const jogSpeedLabel = (s: JogSpeedKey) => (s.endsWith("mm") ? `${s.replace("mm", " mm")} steps` : s);

const OUTPUT_VERB = { toggle: "Toggle", hold: "On while held:", on: "Turn on", off: "Turn off" } as const;

export type GamepadActionInfo = {
  label: string;
  /** What to know about how it behaves, e.g. that it has to be held. */
  hint?: string;
  /** The target isn't on this robot any more. */
  missing?: boolean;
  /** Has to be held for HOLD_MS before it runs. */
  hold?: boolean;
  /** Runs for as long as the button is held. */
  whileHeld?: boolean;
};

const HOLD = { hold: true, hint: "Hold to start" } as const;

/** What an action is called right now, with its target looked up by id. */
export function describeGamepadAction(a: GamepadAction, t: GamepadTargets, button?: GamepadButton): GamepadActionInfo {
  const trigger = button === "lt" || button === "rt";
  const held = { whileHeld: true, hint: trigger ? "While held, speed follows the trigger" : "While held" } as const;
  const lost = (loaded: boolean, label: string | undefined, what: string): GamepadActionInfo => ({
    label: label || `A ${what}`,
    missing: loaded,
    hint: loaded ? `This ${what} isn't on this robot any more` : "Connect to the robot to use this",
  });

  switch (a.type) {
    case "none":       return { label: "Nothing" };
    case "stop":       return { label: "Stop", hint: "Stops all motion and the running program" };
    case "pause":      return { label: "Pause or continue the program", hint: "Press to pause, hold to continue" };
    case "jog":        return { label: `Jog ${JOG_LABEL[a.axis]}${a.dir > 0 ? "+" : "−"}`, ...held };
    case "speedStep":  return { label: a.dir > 0 ? "Jog speed up" : "Jog speed down" };
    case "speedNext":  return { label: "Next jog speed" };
    case "speedSet":   return { label: `Jog speed: ${jogSpeedLabel(a.speed)}` };
    case "modeSwitch": return { label: "Switch XYZ / Tool" };
    case "modeSet":    return { label: `Jog mode: ${a.mode}` };
    case "savePoint":  return { label: "Save position as a new point" };
    case "home":       return { label: "Home the robot", ...HOLD };

    case "auxJog":
    case "gripper": {
      const device = t.aux.find(d => d.deviceId === a.deviceId);
      const axis = findAxis(t.aux, a.deviceId, a.axis);
      if (!device || !axis) return lost(t.connected && t.auxLoaded, a.label, "axis");
      const name = axisLabel(t, device, axis);
      if (a.type === "gripper") {
        const label = a.to === "toggle" ? `Open or close ${name}` : `${a.to === "open" ? "Open" : "Close"} ${name}`;
        return gripperGeom(axis).ok ? { label, hint: "Full stroke" }
          : { label, missing: true, hint: "Set its open and closed positions first" };
      }
      return { label: auxJogLabel(name, axis, a.dir), ...held };
    }

    case "output": {
      const o = outputs(t).find(x => sameOutput(x.target, a.target));
      if (!o) return lost(t.connected, a.label, "output");
      return { label: `${OUTPUT_VERB[a.how]} ${o.label}`, hint: o.where, whileHeld: a.how === "hold" };
    }

    case "program": {
      const p = t.programs.find(x => x.id === a.programId);
      if (!p) return lost(t.connected && t.programsLoaded, a.label, "program");
      return p.isBackground
        ? { label: `Start or stop ${p.name}`, hold: true, hint: "Hold to start, press to stop" }
        : { label: `Run ${p.name}`, ...HOLD };
    }

    case "goToPoint":
    case "updatePoint": {
      const p = t.points.find(x => x.id === a.pointId);
      if (!p) return lost(t.connected, a.label, "point");
      return a.type === "goToPoint"
        ? { label: `Go to ${p.name}`, hold: true, hint: a.move === "MoveL" ? "Straight line, hold to start" : "Joint move, hold to start" }
        : { label: `Save position to ${p.name}`, hold: true, hint: "Hold to overwrite the point" };
    }
  }
}

function auxJogLabel(name: string, axis: AuxAxisChannelState, dir: 1 | -1): string {
  if (axis.role === "Gripper") return `${dir > 0 ? "Open" : "Close"} ${name}`;
  return `Jog ${name} ${dir > 0 ? "+" : "−"}`;
}

/** True when nothing should start on this action without being held first. */
export const startsMotion = (a: GamepadAction) => a.type === "home" || a.type === "goToPoint" || a.type === "program";

/** The picker's groups for this robot, with the action behind each item key. */
export function gamepadActionGroups(t: GamepadTargets): { groups: PickerGroup[]; actions: Map<string, GamepadAction> } {
  const actions = new Map<string, GamepadAction>();
  const item = (action: GamepadAction, label: string, description: string, icon: PickerItem["icon"]): PickerItem => {
    const key = JSON.stringify(action);
    actions.set(key, action);
    return { key, label, description, icon };
  };
  const blue = { color: colors.accent, soft: colors.accentSoft };

  const groups: PickerGroup[] = [
    {
      key: "stop", label: "Stop and pause", description: "These work at any time, also while a program runs",
      icon: OctagonX, color: colors.danger, soft: colors.dangerSoft,
      items: [
        item({ type: "stop" }, "Stop", "Stops all motion and the running program", OctagonX),
        item({ type: "pause" }, "Pause or continue", "Press to pause the program, hold to continue it", Play),
      ],
    },
    {
      key: "jog", label: "Jog the robot", description: "Moves while the button is held", icon: Move3d, ...blue,
      items: (["x", "y", "z", "rz"] as const).flatMap(axis => ([1, -1] as const).map(dir =>
        item({ type: "jog", axis, dir }, `${JOG_LABEL[axis]}${dir > 0 ? "+" : "−"}`,
          axis === "rz" ? "Rotates while held" : "Moves while held, or one step per press at a step speed", Move3d))),
    },
    {
      key: "speed", label: "Speed and mode", description: "Changes how the sticks and buttons jog", icon: Gauge,
      color: accents.purple, soft: accents.purpleSoft,
      items: [
        item({ type: "speedStep", dir: 1 }, "Speed up", "Slow to Normal to Fast", Gauge),
        item({ type: "speedStep", dir: -1 }, "Speed down", "Fast to Normal to Slow", Gauge),
        item({ type: "speedNext" }, "Next speed", "Slow, Normal, Fast, then Slow again", Repeat),
        item({ type: "modeSwitch" }, "Switch XYZ / Tool", "Swaps between the two jog modes", Repeat),
        item({ type: "modeSet", mode: "XYZ" }, "XYZ mode", "Jogs along the room or local axes", Move3d),
        item({ type: "modeSet", mode: "Tool" }, "Tool mode", "Jogs along the tool's own axes", Move3d),
        ...[...JOG_SPEED_KEYS].reverse().map(speed =>
          item({ type: "speedSet", speed }, jogSpeedLabel(speed), "Sets this jog speed", Gauge)),
      ],
    },
  ];

  const axes = t.aux.flatMap(d => d.axes.map(a => ({ d, a, name: axisLabel(t, d, a) })));
  if (axes.length) groups.push({
    key: "axes", label: "Grippers and axes", description: "Moves an auxiliary axis. On a trigger, the speed follows how far you pull it.",
    icon: Brackets, color: accents.cyan, soft: accents.cyanSoft,
    items: axes.flatMap(({ d, a, name }) => {
      const icon = auxRoleMeta(a.role).icon;
      const target = { deviceId: d.deviceId, axis: a.axisIndex, label: name };
      return [
        ...(a.role === "Gripper" && gripperGeom(a).ok ? [
          item({ type: "gripper", ...target, to: "toggle" }, `Open or close ${name}`, "Full stroke, the other way each press", icon),
          item({ type: "gripper", ...target, to: "open" }, `Open ${name}`, "Full stroke with one press", icon),
          item({ type: "gripper", ...target, to: "close" }, `Close ${name}`, "Full stroke with one press", icon),
        ] : []),
        ...([1, -1] as const).map(dir =>
          item({ type: "auxJog", ...target, dir }, `${auxJogLabel(name, a, dir)}${a.role === "Gripper" ? " while held" : ""}`, "Moves while held, stops when you let go", a.role ? icon : Cog)),
      ];
    }),
  });

  groups.push({
    key: "outputs", label: "Outputs", description: "Switches an output", icon: Zap,
    color: accents.orange, soft: accents.orangeSoft,
    // A relay board that was never plugged in isn't worth listing.
    items: outputs(t).filter(o => o.target.kind !== "relay" || t.relay?.relays).flatMap(o => ([
      ["toggle", `Toggle ${o.label}`, "On, then off with the next press"],
      ["hold", `${o.label} while held`, "Goes off when you let go"],
      ["on", `Turn on ${o.label}`, "Stays on"],
      ["off", `Turn off ${o.label}`, "Stays off"],
    ] as const).map(([how, label, text]) =>
      item({ type: "output", target: o.target, how, label: o.label }, label, `${o.where}. ${text}`, how === "hold" ? Hand : Zap))),
  });

  const programs = t.programs.filter(p => p.id);
  if (programs.length) groups.push({
    key: "programs", label: "Programs", description: "Hold the button to start one", icon: Play,
    color: colors.success, soft: colors.successSoft,
    items: programs.map(p => {
      const kind = programKind(p);
      return item({ type: "program", programId: p.id!, label: p.name }, p.name,
        `${kind[0].toUpperCase()}${kind.slice(1)}${p.isBackground ? ". Hold to start, press to stop" : ""}`, Play);
    }),
  });

  groups.push({
    key: "points", label: "Points and homing", description: "Saves the position, or hold to move the robot there", icon: MapPin,
    color: accents.pink, soft: accents.pinkSoft,
    items: [
      item({ type: "savePoint" }, "Save as a new point", "Saves the position under the next free name", Save),
      item({ type: "home" }, "Home the robot", "Hold to run the homing sequence", House),
      ...t.points.filter(p => p.id).flatMap(p => [
        item({ type: "goToPoint", pointId: p.id, move: "MoveL", label: p.name }, `Go to ${p.name}`, "Straight line. Hold to start", MapPin),
        item({ type: "goToPoint", pointId: p.id, move: "MoveJ", label: p.name }, `Go to ${p.name}, joint move`, "Hold to start", MapPin),
        item({ type: "updatePoint", pointId: p.id, label: p.name }, `Save to ${p.name}`, "Hold to overwrite it with the current position", Save),
      ]),
    ],
  });

  groups.push({
    key: "none", label: "Nothing", description: "Leaves the button unused", icon: Ban,
    color: colors.textMuted, soft: colors.surfaceHover,
    items: [item({ type: "none" }, "Nothing", "The button does nothing", Ban)],
  });

  return { groups, actions };
}
