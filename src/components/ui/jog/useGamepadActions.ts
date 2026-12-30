import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { suggestPointName } from "@/src/components/space/pointNames";
import { haptic } from "@/src/components/ui/haptics";
import { auxHoldJog, clampStepHz, gripperGeom } from "@/src/components/ui/io/auxJog";
import type {
  AuxAxisChannelState, AuxDeviceState, BuiltProgram, IoDeviceState, Point, RobotStatus, UsbRelayState,
} from "@/src/models/robotModels";
import { createDefaultStatus } from "@/src/models/robotModels";
import { robotIsHoming, runningMainPrograms } from "@/src/models/robotActivity";
import type {
  GamepadAction, GamepadButton, GamepadMapping, GamepadOutputTarget, JogAxisKey, JogSpeedKey,
} from "@/src/services/gamepadMapping";
import { cancelReliableStop, sendReliableStop } from "@/src/services/reliableStop";
import { robotClient } from "@/src/services/RobotConnectService";
import { describeGamepadAction, findAxis, HOLD_MS, jogSpeedLabel } from "./gamepadTargets";

/** The short message shown over the jog pad. `holdMs` draws a bar filling over that time. */
export type GamepadNotice = { id: number; text: string; tone: "info" | "warn" | "hold"; holdMs?: number };

const NOTICE_MS = 2400;
/** A move we just asked for that never shows up in the status is over (or was refused) by now. */
const LOCK_MS = 1500;
/** Sticks and buttons are dead this long after Stop, and then have to be let go first. */
const AFTER_STOP_MS = 300;
/** A trigger sends a new axis speed at most this often. */
const AUX_UPDATE_MS = 100;
/** The status takes a poll to show an output we just switched. */
const OUTPUT_ECHO_MS = 500;

const CONTINUOUS: JogSpeedKey[] = ["Slow", "Normal", "Fast"];

export type GamepadActionsContext = {
  /** The screen is in front. */
  listening: boolean;
  mapping: GamepadMapping | null;
  jogMode: string;
  selectedSpeed: string;
  /** The on-screen joystick is showing: it only has the continuous speeds. */
  joystick: boolean;
  /** A jog press moves one step instead of moving while held. */
  stepping: boolean;
  /** mm/s for moves to a point. */
  moveSpeed: number;
  jogStart: (axis: JogAxisKey, dir: 1 | -1) => void;
  jogStop: (axis: JogAxisKey, dir: 1 | -1) => void;
  /** A trigger jogging proportionally; 0 lets go. */
  jogAnalog: (key: string, axis: JogAxisKey, dir: 1 | -1, value: number) => void;
  /** Lets go of every jog on this pad and stops it. */
  stopJog: () => void;
  isJogging: () => boolean;
  /** Pages that show the jog speed / mode pass these; without them the actions aren't available. */
  onSpeedChange?: (speed: JogSpeedKey) => void;
  onModeChange?: (mode: "XYZ" | "Tool") => void;
  /** Replaces saving a new point (e.g. the page is teaching one particular point). */
  onSavePoint?: () => void;
  /** Allow programs, homing, moves to points and saving points. Only the Jog page does: a teaching
   *  wizard must not be pulled away from the spot it is working on. */
  fullActions: boolean;
};

type Live = {
  status: RobotStatus;
  points: Point[];
  programs: BuiltProgram[];
  aux: AuxDeviceState[];
  auxLoaded: boolean;
  io: IoDeviceState[];
  relay: UsbRelayState | null;
};

type AuxHold = {
  deviceId: string;
  axis: number;
  info: AuxAxisChannelState;
  /** Signed share per button holding this axis. */
  parts: Map<GamepadButton, number>;
  /** Signed share last sent, 0 = stopped. */
  sent: number;
  sentAt: number;
  /** When it has come to rest after a stop, so the other direction starts from standstill. */
  restAt: number;
  lastDir: number;
  timer: ReturnType<typeof setTimeout> | null;
};

const errorText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : "The robot refused that");

/** Runs what the user picked for each gamepad button. Its callbacks go to useGamepadJog. */
export function useGamepadActions(context: GamepadActionsContext) {
  const ctxRef = useRef(context);
  useEffect(() => { ctxRef.current = context; });

  const [notice, setNotice] = useState<GamepadNotice | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noticeId = useRef(0);

  const live = useRef<Live>({
    status: createDefaultStatus(), points: [], programs: [], aux: [], auxLoaded: false, io: [], relay: null,
  });
  useEffect(() => {
    const l = live.current;
    const offs = [
      robotClient.onStatus(v => { l.status = v; }),
      robotClient.onPoints(v => { l.points = v; }),
      robotClient.onBuiltPrograms(v => { l.programs = v; }),
      robotClient.onAuxAxis(v => { l.aux = v; }),
      robotClient.onIoDevices(v => { l.io = v; }),
      robotClient.onRelayIO(v => { l.relay = v; }),
    ];
    return () => offs.forEach(off => off());
  }, []);

  const say = useCallback((text: string, tone: GamepadNotice["tone"] = "info", holdMs?: number) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice({ id: ++noticeId.current, text, tone, holdMs });
    noticeTimer.current = holdMs ? null : setTimeout(() => setNotice(null), NOTICE_MS);
  }, []);
  useEffect(() => () => { if (noticeTimer.current) clearTimeout(noticeTimer.current); }, []);

  const handlers = useMemo(() => {
    /** What each held button has to let go of. */
    const held = new Map<GamepadButton, () => void>();
    /** The held ones that follow the trigger's travel rather than a press. */
    const following = new Set<GamepadButton>();
    const auxHolds = new Map<string, AuxHold>();
    let pending: { button: GamepadButton; timer: ReturnType<typeof setTimeout> } | null = null;
    /** Something this pad just started: jogging waits until it is over. */
    let lock: { text: string; at: number; seen: boolean } | null = null;
    let quietUntil = 0;
    const outputEcho = new Map<string, { value: boolean; at: number }>();
    const gripperBusyUntil = new Map<string, number>();
    const savedNames = new Set<string>();

    const status = () => live.current.status;
    const targets = () => {
      const l = live.current;
      return {
        connected: l.status.connected, auxLoaded: l.auxLoaded, programsLoaded: true, programs: l.programs, points: l.points,
        aux: l.aux, ioDevices: l.io, relay: l.relay, motionDriver: l.status.motionDriver, motionBoard: l.status.motionBoard,
      };
    };

    function lockText(): string | null {
      if (!lock) return null;
      const s = status();
      const busy = s.moving || robotIsHoming(s) || runningMainPrograms(s).length > 0;
      if (busy) lock.seen = true;
      else if (lock.seen || Date.now() - lock.at > LOCK_MS) lock = null;
      return lock?.text ?? null;
    }

    /** Why the gamepad can't jog or run actions right now; null when it can. */
    function inactiveReason(): string | null {
      const s = status();
      if (!s.connected) return "Not connected to the robot";
      if (runningMainPrograms(s).length > 0) return "A program is running";
      if (robotIsHoming(s)) return "The robot is homing";
      if (ctxRef.current.jogMode === "Joint") return "The gamepad works in XYZ and Tool mode";
      return lockText();
    }

    /** Why nothing new may start moving; null when it may. */
    function busyReason(): string | null {
      const s = status();
      const why = inactiveReason();
      if (why) return why;
      if (s.estopActive || s.estopLatched) return "The emergency stop is active";
      if (s.moving || ctxRef.current.isJogging()) return "Wait until the robot stands still";
      const moving = auxHolds.size > 0 || live.current.aux.some(d => d.axes.some(a => a.active));
      if (moving) return "Wait until the other axes stand still";
      return null;
    }

    const fail = (e: unknown) => say(errorText(e), "warn");

    // ── Auxiliary axes ────────────────────────────────────────────────────────
    // Nothing on the controller ends a continuous axis jog by itself, so every way out of a hold ends
    // in stopAux, and that stop is repeated until the controller has acknowledged it.

    function stopAux(key: string, h: AuxHold) {
      if (h.timer) { clearTimeout(h.timer); h.timer = null; }
      if (h.sent === 0) return;
      const { velocity, decel } = auxHoldJog(h.info, h.sent > 0 ? 1 : -1);
      h.restAt = Date.now() + (Math.abs(h.sent) * velocity / decel) * 1000 + 100;
      h.lastDir = Math.sign(h.sent);
      h.sent = 0;
      const { deviceId, axis } = h;
      sendReliableStop(`aux:${key}`, () => robotClient.stopAux(deviceId, axis, { decel }));
    }

    function driveAux(key: string, h: AuxHold) {
      if (h.timer) { clearTimeout(h.timer); h.timer = null; }
      let net = 0;
      for (const v of h.parts.values()) net += v;
      net = Math.max(-1, Math.min(1, net));
      if (h.parts.size === 0 || net === 0) {
        stopAux(key, h);
        if (h.parts.size === 0) {
          // Kept until it has come to rest, so a quick press the other way still waits for that.
          h.timer = setTimeout(() => { if (h.parts.size === 0) auxHolds.delete(key); }, Math.max(0, h.restAt - Date.now()));
        }
        return;
      }
      const now = Date.now();
      if (h.sent !== 0 && Math.sign(net) !== Math.sign(h.sent)) stopAux(key, h);
      let wait = 0;
      if (h.sent === 0) wait = h.lastDir !== 0 && h.lastDir !== Math.sign(net) ? h.restAt - now : 0;
      else {
        if (net === h.sent) return;
        wait = h.sentAt + AUX_UPDATE_MS - now;
      }
      if (wait > 0) { h.timer = setTimeout(() => driveAux(key, h), wait); return; }

      const { velocity, accel } = auxHoldJog(h.info, net > 0 ? 1 : -1);
      h.sent = net;
      h.sentAt = now;
      cancelReliableStop(`aux:${key}`);
      robotClient.jogAux({
        deviceId: h.deviceId, axis: h.axis, velocity: clampStepHz(Math.abs(net) * velocity) * Math.sign(net), accel,
      }).catch(fail);
    }

    function holdAux(button: GamepadButton, a: Extract<GamepadAction, { type: "auxJog" }>, value: number) {
      const key = `${a.deviceId}:${a.axis}`;
      let h = auxHolds.get(key);
      if (value === 0) {
        if (h?.parts.delete(button)) driveAux(key, h);
        return;
      }
      if (!h) {
        const info = findAxis(live.current.aux, a.deviceId, a.axis);
        if (!info) return;
        // A full stroke is still running on this axis; pressing its button again stops it.
        if ((gripperBusyUntil.get(key) ?? 0) > Date.now()) return;
        h = { deviceId: a.deviceId, axis: a.axis, info, parts: new Map(), sent: 0, sentAt: 0, restAt: 0, lastDir: 0, timer: null };
        auxHolds.set(key, h);
      }
      h.parts.set(button, a.dir * value);
      driveAux(key, h);
    }

    async function moveGripper(a: Extract<GamepadAction, { type: "gripper" }>) {
      const key = `${a.deviceId}:${a.axis}`;
      // Pressed again on the way: stop where it is.
      if ((gripperBusyUntil.get(key) ?? 0) > Date.now()) {
        gripperBusyUntil.delete(key);
        const info = findAxis(live.current.aux, a.deviceId, a.axis);
        const decel = info ? auxHoldJog(info, 1).decel : undefined;
        sendReliableStop(`aux:${key}`, () => robotClient.stopAux(a.deviceId, a.axis, { decel }));
        say("Stopped");
        return;
      }
      await robotClient.getAuxState(); // the stroke is measured from where it is now
      if (inactiveReason()) return;
      const axis = findAxis(live.current.aux, a.deviceId, a.axis);
      if (!axis) return;
      const g = gripperGeom(axis);
      const at = axis.position / g.spm;
      const opening = a.to === "open" || (a.to === "toggle" && Math.abs(at - g.closed) < Math.abs(at - g.open));
      const steps = Math.round(((opening ? g.open : g.closed) - at) * g.spm);
      const name = axis.name || `axis ${axis.axisIndex}`;
      if (steps === 0) { say(`${name} is already ${opening ? "open" : "closed"}`); return; }
      const velocity = clampStepHz((opening ? g.openVel : g.closeVel) * g.spm);
      const ramp = g.accel > 0 ? Math.max(1, Math.round(g.accel * g.spm)) : undefined;
      gripperBusyUntil.set(key, Date.now() + (Math.abs(steps) / velocity + velocity / (ramp ?? 3200)) * 1000);
      cancelReliableStop(`aux:${key}`);
      say(`${opening ? "Opening" : "Closing"} ${name}`);
      await robotClient.moveAux(a.deviceId, a.axis, steps, velocity, ramp, ramp);
    }

    // ── Outputs ───────────────────────────────────────────────────────────────

    function writeOutput(t: GamepadOutputTarget, value: boolean): Promise<unknown> {
      outputEcho.set(JSON.stringify(t), { value, at: Date.now() });
      if (t.kind === "board") return robotClient.setSTBOutput(t.output, value);
      if (t.kind === "relay") return robotClient.setRelay(t.relay, value);
      return robotClient.setIoOutput(t.deviceId, t.pin, value);
    }

    function readOutput(t: GamepadOutputTarget): boolean {
      const echo = outputEcho.get(JSON.stringify(t));
      if (echo && Date.now() - echo.at < OUTPUT_ECHO_MS) return echo.value;
      if (t.kind === "board") return !!(status() as unknown as Record<string, unknown>)[`output${t.output}`];
      if (t.kind === "relay") return !!live.current.relay?.relays?.[t.relay - 1];
      return !!live.current.io.find(d => d.id === t.deviceId)?.pins.find(p => p.pin === t.pin)?.value;
    }

    // ── Hold to start ─────────────────────────────────────────────────────────

    function cancelPending(quiet = false) {
      if (!pending) return;
      clearTimeout(pending.timer);
      pending = null;
      if (quiet) setNotice(null);
    }

    function holdToRun(button: GamepadButton, text: string, run: () => void, blocked: () => string | null) {
      const why = blocked();
      if (why) { say(why, "warn"); return; }
      cancelPending();
      // Anything moving an axis outside this page shows up here before the hold is over.
      robotClient.getAuxState().catch(() => {});
      say(text, "hold", HOLD_MS);
      const timer = setTimeout(() => {
        pending = null;
        const now = blocked();
        if (now) { say(now, "warn"); return; }
        haptic("medium");
        run();
      }, HOLD_MS);
      pending = { button, timer };
    }

    const startLock = (text: string) => { lock = { text, at: Date.now(), seen: false }; };
    /** Send something that sets the robot moving; jogging waits for it. */
    function launch(text: string, send: Promise<unknown>) {
      startLock(text);
      say(text);
      send.catch(e => { lock = null; fail(e); });
    }

    // ── Release and stop ──────────────────────────────────────────────────────

    function releaseAll() {
      cancelPending(true);
      const all = [...held.values()];
      held.clear();
      following.clear();
      all.forEach(letGo => letGo());
      for (const [key, h] of auxHolds) { h.parts.clear(); driveAux(key, h); }
    }

    function stopEverything() {
      quietUntil = Date.now() + AFTER_STOP_MS;
      const running = runningMainPrograms(status());
      releaseAll();
      lock = null;
      ctxRef.current.stopJog();
      if (!status().connected) { say("Not connected. Stop was not sent", "warn"); return; }
      // The program first, or it would carry on with its next step.
      running.forEach(p => { robotClient.stopProgram(p.name).catch(() => {}); });
      say("Stopping");
      robotClient.hardStop().then(() => say("Stopped"), () => say("The robot did not confirm the stop", "warn"));
    }

    function pauseOrContinue(button: GamepadButton) {
      const s = status();
      if (!s.connected) { say("Not connected to the robot", "warn"); return; }
      const running = runningMainPrograms(s);
      if (running.length) {
        running.forEach(p => { robotClient.stopProgram(p.name).catch(fail); });
        say(`Paused ${running[0].name}`);
        return;
      }
      const background = new Set(live.current.programs.filter(b => b.isBackground).map(b => b.name));
      const stopped = s.programs.filter(p => p.status === "Stopped" && !background.has(p.name));
      const p = stopped.find(x => x.pauseReason) ?? stopped[0];
      if (!p) { say("No program to pause or continue"); return; }
      if (!ctxRef.current.fullActions) { say("Programs start from the Jog page", "warn"); return; }
      const id = live.current.programs.find(b => b.name === p.name)?.id;
      holdToRun(button, `Hold to continue ${p.name}`,
        () => launch(`Continuing ${p.name}`, robotClient.startProgram(p.name, id)), busyReason);
    }

    // ── Buttons ───────────────────────────────────────────────────────────────

    const isProportional = (button: GamepadButton, a: GamepadAction) =>
      (button === "lt" || button === "rt") && (a.type === "auxJog" || (a.type === "jog" && !ctxRef.current.stepping));

    function setSpeed(speed: JogSpeedKey) {
      const c = ctxRef.current;
      if (!c.onSpeedChange) { say("Change the speed on this page", "warn"); return; }
      if (c.joystick && speed.endsWith("mm")) { say("Steps need the Buttons control", "warn"); return; }
      c.onSpeedChange(speed);
      say(`Speed: ${jogSpeedLabel(speed)}`);
    }

    function onButtonDown(button: GamepadButton) {
      const c = ctxRef.current;
      const a = c.mapping?.[button];
      if (!a || a.type === "none") return;
      if (a.type === "stop") { stopEverything(); return; }
      if (a.type === "pause") { pauseOrContinue(button); return; }

      if (Date.now() < quietUntil) return;
      const why = inactiveReason();
      if (why) { say(why, "warn"); return; }

      const info = describeGamepadAction(a, targets(), button);
      if (info.missing) { say(info.hint ? `${info.label}: ${info.hint}` : info.label, "warn"); return; }
      if (isProportional(button, a)) return; // onTrigger drives it

      const needsFull = a.type === "program" || a.type === "home" || a.type === "goToPoint" || a.type === "savePoint" || a.type === "updatePoint";
      if (needsFull && !c.fullActions && !(a.type === "savePoint" && c.onSavePoint)) {
        say("This works on the Jog page", "warn");
        return;
      }

      switch (a.type) {
        case "jog":
          held.set(button, () => ctxRef.current.jogStop(a.axis, a.dir));
          c.jogStart(a.axis, a.dir);
          return;
        case "auxJog":
          held.set(button, () => holdAux(button, a, 0));
          holdAux(button, a, 1);
          return;

        case "speedSet": setSpeed(a.speed); return;
        case "speedStep":
        case "speedNext": {
          const at = CONTINUOUS.indexOf(c.selectedSpeed as JogSpeedKey);
          // From a step size, any change lands on Slow.
          const next = at < 0 ? 0 : a.type === "speedNext" ? (at + 1) % CONTINUOUS.length
            : Math.max(0, Math.min(CONTINUOUS.length - 1, at + a.dir));
          setSpeed(CONTINUOUS[next]);
          return;
        }
        case "modeSwitch":
        case "modeSet": {
          const mode = a.type === "modeSet" ? a.mode : c.jogMode === "Tool" ? "XYZ" : "Tool";
          if (!c.onModeChange) { say("The jog mode is fixed on this page", "warn"); return; }
          if (mode !== c.jogMode) {
            // The same stick means another direction now: stop, and start again from the middle.
            releaseAll();
            c.stopJog();
            c.onModeChange(mode);
          }
          say(`Mode: ${mode}`);
          return;
        }

        case "gripper": moveGripper(a).catch(fail); return;

        case "output": {
          const name = info.label.replace(/^(Toggle|On while held:|Turn on|Turn off) /, "");
          const value = a.how === "toggle" ? !readOutput(a.target) : a.how !== "off";
          const key = `out:${JSON.stringify(a.target)}`;
          cancelReliableStop(key);
          if (a.how === "hold") {
            held.set(button, () => { sendReliableStop(key, () => writeOutput(a.target, false)); say(`${name} off`); });
          }
          writeOutput(a.target, value).catch(fail);
          say(`${name} ${value ? "on" : "off"}`);
          return;
        }

        case "program": {
          const p = live.current.programs.find(x => x.id === a.programId);
          if (!p) return;
          if (p.isBackground && status().backgroundPrograms.some(b => (b.id ? b.id === p.id : b.name === p.name))) {
            robotClient.stopBackgroundProgram(p.name, p.id).then(() => say(`Stopped ${p.name}`), fail);
            return;
          }
          holdToRun(button, `Hold to start ${p.name}`, () => {
            if (p.isBackground) robotClient.startBackgroundProgram(p.name, p.id).then(() => say(`Started ${p.name}`), fail);
            else launch(`Starting ${p.name}`, robotClient.startProgram(p.name, p.id));
          }, busyReason);
          return;
        }
        case "home":
          holdToRun(button, "Hold to home the robot", () => launch("Homing", robotClient.sendCommand("Home")), busyReason);
          return;
        case "goToPoint":
          holdToRun(button, `Hold to go to ${info.label.replace(/^Go to /, "")}`, () => {
            const p = live.current.points.find(x => x.id === a.pointId);
            if (!p) return;
            launch(`Moving to ${p.name}`, robotClient.sendCommand(a.move, { name: p.name, speed: ctxRef.current.moveSpeed }));
          }, () => busyReason() ?? (status().faulted ? "Clear the joint limit fault first" : null));
          return;

        case "savePoint": {
          if (c.onSavePoint) { c.onSavePoint(); return; }
          const name = suggestPointName(live.current.points, savedNames);
          savedNames.add(name);
          robotClient.sendCommand("TeachPoint", { name }).then(() => say(`Saved ${name}`), e => { savedNames.delete(name); fail(e); });
          return;
        }
        case "updatePoint":
          holdToRun(button, `Hold to overwrite ${info.label.replace(/^Save position to /, "")}`, () => {
            const p = live.current.points.find(x => x.id === a.pointId);
            if (!p) return;
            robotClient.sendCommand("TeachPoint", { name: p.name }).then(() => say(`Saved to ${p.name}`), fail);
          }, inactiveReason);
          return;
      }
    }

    function onButtonUp(button: GamepadButton) {
      if (pending?.button === button) { cancelPending(); say("Let go too early, nothing was started"); }
      if (!following.has(button)) letGoOf(button);
    }

    function letGoOf(button: GamepadButton) {
      const letGo = held.get(button);
      held.delete(button);
      following.delete(button);
      letGo?.();
    }

    function onTrigger(button: GamepadButton, value: number) {
      if (value === 0) { if (following.has(button)) letGoOf(button); return; }
      const a = ctxRef.current.mapping?.[button];
      if (!a || !isProportional(button, a)) return;
      if (Date.now() < quietUntil) return;
      following.add(button);
      if (a.type === "jog") {
        const key = `trigger:${button}`;
        held.set(button, () => ctxRef.current.jogAnalog(key, a.axis, a.dir, 0));
        ctxRef.current.jogAnalog(key, a.axis, a.dir, value);
      } else if (a.type === "auxJog") {
        held.set(button, () => holdAux(button, a, 0));
        holdAux(button, a, value);
      }
    }

    return {
      isActive: () => Date.now() >= quietUntil && inactiveReason() == null,
      onButtonDown, onButtonUp, onTrigger, onReleaseAll: releaseAll,
    };
  }, [say]);

  // Axis settings (speeds, names) may have changed since they were last read.
  const usesAux = !!context.mapping && Object.values(context.mapping).some(a => a.type === "auxJog" || a.type === "gripper");
  const { listening } = context;
  useEffect(() => {
    if (!usesAux || !listening) return;
    const l = live.current;
    let asked = false;
    return robotClient.onStatus(s => {
      if (!s.connected) { asked = false; l.auxLoaded = false; return; }
      if (asked) return;
      asked = true;
      robotClient.getAuxState().then(() => { l.auxLoaded = true; }, () => {});
    });
  }, [usesAux, listening]);

  return { ...handlers, notice };
}
