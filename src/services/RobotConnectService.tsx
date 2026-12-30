import { startConnecting, stopConnecting } from "../connections/connectingTime";
import { getSelectedRobot, setSelectedRobot, subscribeRobot } from "../connections/robotState";
import { pickReachableEndpoint } from "./addressPick";
import { enrichByAddress, knownEndpoints } from "./connectionStore";
import { robotDiscovery } from "./RobotDiscoveryService";
import { AuxDeviceState, BuiltProgram, ExecuteOptions, FormatProgramTextResult, ParseProgramTextResult, ProgramTextMapEntry, StepCatalog, TextProblem, CalibrationDetectOptions, CalibrationRobotPoint, CalibrationSession, CalibrationSolveResult, CalibrationTaughtDot, CameraCalibration, CameraCodec, CameraDecoder, CameraSourceTestResult, CameraSourceType, CameraState, CameraStream, CameraTransport, DeviceState, Matrix3, PluginConfigValues, PluginContributions, PluginDetail, PluginLogPage, PluginSummary, ExpressionEvaluation, ExpressionSymbols, ProgramRevision, ValidationProblem, Grid, IoHistoryWindow, IoRecordingMeta, IoSample, Local, IoDeviceState, NeoPixelColor, Point, ProgramImageSnapshot, ProgramStatus, ProgramSummary, ProgramVariableSnapshot, RobotInfo, RobotStack, RobotStatus, SerialDeviceConfigInput, SerialDeviceState, SerialPortInfo, Tool, UsbRelayState, VisionProgram, VisionResult, createDefaultStatus } from "../models/robotModels";
import { normalizeVisionProgram, type Pose, type Region } from "../models/visionTools";
import { conveyorToWire, normalizeConveyor, setConveyorNames, normalizeConveyorCalibration, normalizeConveyorSample, normalizeConveyorStatus, wireList } from "../models/conveyors";
import type { Conveyor, ConveyorCalibration, ConveyorSample, ConveyorStatus, GcodeAxisFields, GcodeCheck, GcodeZeroFields } from "../models/robotModels";
type MessageHandler<T = any>  = (data: T) => void;
type StatusListener           = (status: RobotStatus)                    => void;
type PointsListener           = (points: Point[])                        => void;
type ToolsListener            = (tools: Tool[])                          => void;
type LocalsListener           = (locals: Local[])                        => void;
type BuiltProgramsListener    = (programs: BuiltProgram[])               => void;
type IoDevicesListener           = (ioDevices: IoDeviceState[])                     => void;
type SerialDevicesListener       = (serialDevices: SerialDeviceState[])             => void;
type RelayIOListener          = (relay: UsbRelayState | null)            => void;
type AuxAxisListener          = (aux: AuxDeviceState[])                  => void;
type CamerasListener          = (cameras: CameraState[])                 => void;
type ProgramImagesListener    = (images: Record<string, string | null>)  => void;
type GridsListener            = (grids: Grid[])                          => void;
type StacksListener           = (stacks: RobotStack[])                   => void;
/** The conveyor list, and whether the controller has conveyor tracking at all (null = not known yet). */
export type ConveyorsSnapshot = { conveyors: Conveyor[]; supported: boolean | null };
type PendingAck = {
  resolve: (value: any) => void;
  reject: (reason?: any) => void;
};

type MoveParams = {
  x?: number
  y?: number
  z?: number
  rz?: number
  speed?: number
  accel?: number
  decel?: number
}

// ---------------------------------------------------------------------------
// Generic pub/sub topic — lightweight alternative to per-topic listener arrays.
// Listeners are stored in a Set (deduplicates accidental double-subscriptions).
// on() returns an unsubscribe function; emit() broadcasts the current value.
// ---------------------------------------------------------------------------
function createTopic<T>() {
  const listeners = new Set<(v: T) => void>();
  return {
    listeners,
    on(cb: (v: T) => void): () => void {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
    emit(v: T): void { listeners.forEach(cb => cb(v)); },
  };
}

export class RobotConnectService {
  private statusListeners:        StatusListener[]        = [];
  // Topics created via createTopic<T>() — replaces per-topic listener arrays
  private readonly pointsTopic        = createTopic<Point[]>();
  private readonly toolsTopic         = createTopic<Tool[]>();
  private readonly localsTopic        = createTopic<Local[]>();
  private readonly builtProgramsTopic = createTopic<BuiltProgram[]>();
  private readonly ioDevicesTopic        = createTopic<IoDeviceState[]>();
  private readonly serialDevicesTopic    = createTopic<SerialDeviceState[]>();
  private readonly relayIOTopic       = createTopic<UsbRelayState | null>();
  private readonly auxAxisTopic       = createTopic<AuxDeviceState[]>();
  private readonly camerasTopic       = createTopic<CameraState[]>();
  private readonly programImagesTopic = createTopic<Record<string, string | null>>();
  private readonly gridsTopic         = createTopic<Grid[]>();
  private readonly stacksTopic        = createTopic<RobotStack[]>();
  private readonly conveyorsTopic     = createTopic<ConveyorsSnapshot>();
  private readonly conveyorStatusTopic = createTopic<ConveyorStatus[]>();
  private status:       RobotStatus        = createDefaultStatus();
  private connecting:   boolean            = false;
  private points:       Point[]            = [];
  private tools:        Tool[]             = [];
  private locals:       Local[]            = [];
  private builtPrograms:  BuiltProgram[]                = [];
  private ioDevices:         IoDeviceState[]                   = [];
  private relayIO:        UsbRelayState | null          = null;
  private lastRelayJson:  string                        = "";
  private lastIoDevicesJson:  string                        = "";
  private serialDevices:  SerialDeviceState[]           = [];
  private lastSerialDevicesJson: string                 = "";
  private auxAxis:        AuxDeviceState[]              = [];
  private cameras:        CameraState[]                 = [];
  private programImages:  Record<string, string | null> = {};
  private grids:          Grid[]                        = [];
  private stacks:         RobotStack[]                  = [];
  private conveyors:      ConveyorsSnapshot             = { conveyors: [], supported: null };
  private conveyorStatus: ConveyorStatus[]              = [];
  private lastConveyorStatusJson                        = "";
  private conveyorRefetchAt                             = 0;

  private ws: WebSocket | null = null;
  private url?: string;
  private reconnect: boolean;
  private reconnectIntervalMs: number;
  private unsubscribe?: () => void;

  private messageHandlers: MessageHandler[] = [];
  private get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }
  private statusInterval: any = null;
  /** The robot `status` belongs to (connectTo resets the status when this changes). */
  private statusUrl = "";

  private pendingAcks = new Map<string, PendingAck>();

  constructor() {
    this.reconnect = true;
    this.reconnectIntervalMs = 1000;
  }

  // -------------------------
  // Connection management
  // -------------------------
  start() {
    this.unsubscribe = subscribeRobot(robot => {
      if (!robot) return;
      this.url = `ws://${robot.ipAddress}:${robot.port}/control`;
    });

    // Auto-reconnect to the last connected robot (persisted across page refreshes).
    const persisted = getSelectedRobot();
    if (persisted) {
      this.url = this.statusUrl = `ws://${persisted.ipAddress}:${persisted.port}/control`;
      this.reconnect = true;
      startConnecting();
      this.connect();
    }
  }

  connectTo(robot: RobotInfo) {
    const url = `ws://${robot.ipAddress}:${robot.port}/control`;
    const otherRobot = url !== this.statusUrl;
    this.url = this.statusUrl = url;

    // Disconnect from any existing connections
    this.disconnect();

    // A different robot starts from a clean status: updates are merged into the previous one, so a
    // field the new controller doesn't send (an older build) would keep the last robot's value.
    if (otherRobot) {
      this.status = createDefaultStatus();
      this.statusListeners.forEach(cb => cb(this.status));
    }

    // Allow the connection to reconnect if it drops
    this.reconnect = true;

    // Start connecting to the new address
    startConnecting();
    this.connect();
  }

  /** While reconnecting: if discovery now lists the selected robot (same serial) at another address —
   *  it moved networks, or the address it was picked at isn't reachable from here — switch to that one. */
  private followDiscoveredAddress() {
    const selected = getSelectedRobot();
    if (!selected?.serialNumber) return;
    const found = robotDiscovery.find(selected.serialNumber);
    if (!found || (found.ipAddress === selected.ipAddress && found.port === selected.port)) return;
    console.log("[RobotWS] Robot found at", `${found.ipAddress}:${found.port}`, "— switching");
    this.url = `ws://${found.ipAddress}:${found.port}/control`;
    setSelectedRobot({ ...selected, ipAddress: found.ipAddress, port: found.port });
  }

  /** Every few failed reconnects: probe the other addresses the selected robot is known on
   *  (saved/recent entries for the same robot) and switch to the best one that answers. */
  private reconnectFailures = 0;
  private tryKnownAddresses() {
    if (++this.reconnectFailures % 5 !== 0) return;
    const selected = getSelectedRobot();
    if (!selected) return;
    knownEndpoints(selected).then(async endpoints => {
      if (endpoints.length <= 1) return;
      const best = await pickReachableEndpoint(endpoints);
      const cur = getSelectedRobot();
      if (!best || this.connected || cur !== selected) return;
      if (best.host === selected.ipAddress && best.port === selected.port) return;
      console.log("[RobotWS] Robot answers at", `${best.host}:${best.port}`, "— switching");
      this.url = `ws://${best.host}:${best.port}/control`;
      setSelectedRobot({ ...selected, ipAddress: best.host, port: best.port });
    }).catch(() => {});
  }

  connect() {
    // Validate there is a url
    if (!this.url) return;

    // Already a websocket connected need to close it first to reconnect
    if (this.ws && this.connected) return;

    // Be paitent if the websocket is in the middle of connecting
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return;
    }

    // Avoid double connections
    if (this.connecting)
      return;

    console.log("[RobotWS] Connecting to", this.url);
    // Handlers act only while this is still the current socket: one let go by disconnect()
    // (e.g. still connecting to an address that never answered) must not touch the next one.
    const ws = new WebSocket(this.url);
    this.ws = ws;
    this.connecting = true;

    ws.onopen = () => {
      if (this.ws !== ws) { try { ws.close(); } catch {} return; }
      this.connecting = false;
      this.reconnectFailures = 0;
      console.log("[RobotWS] Connected");
      stopConnecting();
      this.emitStatus({ connected: true });
      this.startStatusPolling();
      // Eagerly load all repositories on connect so initial data is available
      // regardless of whether lastXxxUpdate timestamps have changed.
      this.getPoints().catch(() => {});
      this.getTools().catch(() => {});
      this.getLocals().catch(() => {});
      this.getBuiltPrograms().catch(() => {});
      this.getPrograms().catch(() => {});
      this.getGrids().catch(() => {});
      this.getStacks().catch(() => {});
      this.getConveyors().catch(() => {});
      this.getIO().catch(() => {});
      this.getAuxState().catch(() => {});
      this.getRobotInfo().then((info: any) => {
        const selected = getSelectedRobot();
        if (!selected) return;
        setSelectedRobot({
          ...selected,
          robotName:    info.robotName    || selected.robotName,
          robotType:    info.robotType    || selected.robotType,
          serialNumber: info.serialNumber || selected.serialNumber,
        });
        // Backfill the stored recent/saved entry (recorded as a bare "Manual" placeholder
        // for IP connects) with the real identity so a starred connection shows the robot.
        enrichByAddress(selected.ipAddress, selected.port, {
          robotName:    info.robotName,
          robotType:    info.robotType,
          serialNumber: info.serialNumber,
        }).catch(() => {});
      }).catch(() => {});
    };

    ws.onclose = (event: any) => {
      if (this.ws !== ws) return;
      // React Native dispatches a bare Event for `error` with no detail, then
      // forwards the native failure text here as `reason`. This is the only
      // place the actual cause (refused, unreachable, ...) is visible.
      const reason = event?.reason;
      console.log("[RobotWS] Disconnected from", this.url, reason ? `— ${reason}` : "");
      if (this.connected) startConnecting(); // it dropped; a failed retry keeps the time running
      this.emitStatus({ connected: false });

      this.cleanup();

      if (this.reconnect) {
        this.followDiscoveredAddress();
        this.tryKnownAddresses();
        setTimeout(() => this.connect(), this.reconnectIntervalMs);
      }
    };

    ws.onerror = () => {
      // Deliberately quiet — the close handler above always follows and is the
      // one that carries the reason.
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      let data: any;

      try {
        data = JSON.parse(event.data);
      } catch {
        console.warn("[RobotWS] Invalid JSON:", event.data);
        return;
      }

      // Handle ACKs internally
      if (data?.type === "ack" && typeof data.id === "string") {
        this.decodeCommand(data);
      }
  
      // Forward everything else
      this.messageHandlers.forEach((cb) => cb(data));
    };
  }

  decodeCommand(data: any){
    const pending = this.pendingAcks.get(data.id);

    if (!pending)
      return;

    // A failed command must reject its caller — the server reports handler
    // errors as ok:false + error. Resolving these silently made failures
    // (e.g. configuring pins on a disconnected Nano) look like successes.
    // ParseProgramText's result has its own `ok` (false = the text has parse errors), which the
    // server merges over the ack's. That is a normal answer, not a failure: it has no `error`.
    const resultOk = data.command === "ParseProgramText" && data.error == null && Array.isArray(data.problems);
    if (data.ok === false && !resultOk) {
      this.pendingAcks.delete(data.id);
      // badConfig-style failures name the offending field; keep it in the text so
      // callers can highlight it (see toPluginConfigError).
      pending.reject(typeof data.field === "string" && data.field
        ? `${data.error ?? "failed"}${data.message ? `: ${data.message}` : ""} (field ${data.field})`
        : data.error ?? `Command "${data.command}" failed`);
      return;
    }

    switch (data.command){
      case "GetStatus":
        // The full program list now rides behind lastProgramUpdate (fetched via GetPrograms,
        // not re-sent every poll). The status carries only a compact `activePrograms` live
        // block for running programs — overlay it on the cached summaries so status.programs
        // stays the merged, up-to-date list consumers already read.
        {
          let active = data.activePrograms;
          if (typeof active === "string") { try { active = JSON.parse(active); } catch { active = []; } }
          if (!Array.isArray(active)) active = [];
          this.lastActivePrograms = active;
          data.programs = this.mergePrograms(active);
          // Status is merged into the previous robot's, so a field an older controller doesn't send
          // would keep the last robot's value (an ASTRO after an ASTRO Mini showed the CNC Shield).
          // No motionDriver = an STB4100 controller.
          data.motionDriver ??= "STB4100";
          data.motionBoard  ??= null;
          // Don't let the raw live block into the status object: it's a fresh array each poll
          // and statusEq compares unknown fields by reference, which would force a re-render
          // every tick and defeat the point of this change.
          delete data.activePrograms;
        }
        if (typeof data.backgroundPrograms === "string") {
          try { data.backgroundPrograms = JSON.parse(data.backgroundPrograms); } catch { data.backgroundPrograms = []; }
        }
        if (!Array.isArray(data.backgroundPrograms)) {
          data.backgroundPrograms = [];
        }
        if (typeof data.plugins === "string") {
          try { data.plugins = JSON.parse(data.plugins); } catch { data.plugins = []; }
        }
        if (data.plugins !== undefined && !Array.isArray(data.plugins)) {
          data.plugins = [];
        }
        // Relay board state now rides along in the status broadcast so relays
        // changed by a running program update live (not just on page entry).
        this.updateRelayFromStatus(data.relay);
        // Nano state likewise rides along so live values (load-cell readings in
        // particular) update every poll, not only on GetIO at page entry.
        this.updateIoDevicesFromStatus(data.ioDevices);
        // Generic serial devices ride along too, so the console (recentLines) and connected flag
        // update live every poll, mirroring the nano path.
        this.updateSerialDevicesFromStatus(data.serialDevices);
        // Conveyor live state (≤ 10 Hz) goes to its own store, not the status object, so a moving
        // belt re-renders only the conveyor views.
        this.updateConveyorsFromStatus(data.conveyors);
        delete data.conveyors;
        {
          // The ack envelope isn't status: its `id` is new on every poll, which made every poll
          // look like a change (the whole app re-rendered 10× a second with the robot idle).
          const { id: _id, type: _type, command: _command, ok: _ok, ...statusData } = data;
          this.emitStatus(statusData);
        }
        break;
      
      case "GetPoints":
        console.log("GetPoints Decode");
        this.decodePoints(data);
        break;

      case "GetTools":
        this.decodeTools(data);
        break;

      case "GetLocals":
        this.decodeLocals(data);
        break;

      case "GetBuiltPrograms":
        this.decodeBuiltPrograms(data);
        break;

      case "GetPrograms":
        this.decodePrograms(data);
        break;

      case "GetGrids":
        this.decodeGrids(data);
        break;

      case "GetStacks":
        this.decodeStacks(data);
        break;

      case "GetIO":
        this.decodeIO(data);
        break;

      case "GetAuxState":
        this.decodeAuxState(data);
        break;

      case "GetCameras":
        this.decodeCameras(data);
        break;
    }

    this.pendingAcks.delete(data.id);
    pending.resolve(data);
  }

  private decodeAuxState(data: any) {
    if (!data.state) { this.auxAxis = []; this.emitAuxAxis(); return; }
    try {
      const parsed = JSON.parse(data.state);
      this.auxAxis = Array.isArray(parsed) ? (parsed as AuxDeviceState[]) : [];
    } catch {
      this.auxAxis = [];
    }
    this.emitAuxAxis();
  }

  private decodeCameras(data: any) {
    if (!data.cameras) { this.cameras = []; this.emitCameras(); return; }
    try {
      const parsed = JSON.parse(data.cameras);
      this.cameras = Array.isArray(parsed) ? (parsed as CameraState[]) : [];
    } catch {
      this.cameras = [];
    }
    this.emitCameras();
  }

  // Apply the relay board state carried in the status broadcast (an object,
  // unlike the JSON string GetIO returns). Only emits when it actually changed,
  // so relay-page consumers don't re-render on every status tick.
  private updateRelayFromStatus(relay: any) {
    if (!relay || typeof relay !== "object") return;
    const json = JSON.stringify(relay);
    if (json === this.lastRelayJson) return;
    this.lastRelayJson = json;
    this.relayIO = relay as UsbRelayState;
    this.emitRelayIO();
  }

  // Apply nano state carried in the status broadcast. `data.ioDevices` is a JSON string
  // (same shape GetIO returns). Only reparse + emit when the string changed, so the
  // 100ms poll re-renders nano consumers on real change (e.g. a streaming load cell)
  // but not when every digital pin is steady.
  private updateIoDevicesFromStatus(ioDevices: any) {
    if (typeof ioDevices !== "string") return;
    if (ioDevices === this.lastIoDevicesJson) return;
    this.lastIoDevicesJson = ioDevices;
    try {
      const parsed = JSON.parse(ioDevices);
      this.ioDevices = Array.isArray(parsed) ? (parsed as IoDeviceState[]) : [];
    } catch {
      this.ioDevices = [];
    }
    this.emitIoDevices();
  }

  // Apply serial-device state carried in the status broadcast. `data.serialDevices` is a JSON
  // string (same shape GetSerialDevices returns). Only reparse + emit when the string changed.
  private updateSerialDevicesFromStatus(serialDevices: any) {
    if (typeof serialDevices !== "string") return;
    if (serialDevices === this.lastSerialDevicesJson) return;
    this.lastSerialDevicesJson = serialDevices;
    try {
      const parsed = JSON.parse(serialDevices);
      this.serialDevices = Array.isArray(parsed) ? (parsed as SerialDeviceState[]) : [];
    } catch {
      this.serialDevices = [];
    }
    this.emitSerialDevices();
  }

  private decodeIO(data: any) {
    // Nano devices
    if (!data.ioDevices) {
      this.ioDevices = [];
    } else {
      try {
        const parsed = JSON.parse(data.ioDevices);
        this.ioDevices = Array.isArray(parsed) ? (parsed as IoDeviceState[]) : [];
      } catch {
        this.ioDevices = [];
      }
    }
    this.emitIoDevices();

    // USB relay board
    if (!data.relay) {
      this.relayIO = null;
    } else {
      try {
        const parsed = JSON.parse(data.relay);
        this.relayIO = parsed as UsbRelayState;
      } catch {
        this.relayIO = null;
      }
    }
    this.emitRelayIO();
  }

  private decodePoints(data: any) {
    if (!data.points) { this.points = []; this.emitPoints(); return; }

    let parsed: any[];

    try {
      parsed = JSON.parse(data.points);
    } catch {
      console.warn("[RobotWS] Failed to parse points JSON");
      this.points = [];
      this.emitPoints();
      return;
    }

    if (!Array.isArray(parsed)) { this.points = []; this.emitPoints(); return; }

    this.points = parsed.map((p: any): Point => ({
      id: p.id ?? p.Id ?? "",
      name: p.Name,
      description: p.Description ?? p.description ?? "",
      lastUpdatedUnixMs: p.LastUpdatedUnixMs,
      x: p.X,
      y: p.Y,
      z: p.Z,
      rx: p.RX,
      ry: p.RY,
      rz: p.RZ
    }));

    this.emitPoints();
  }

  disconnect() {
    this.reconnect = false;
    // The socket being let go (open, or still connecting to an address that may never answer) is
    // closed; its handlers ignore it from here on (see connect), so its late close can't tear down
    // the next connection or start a reconnect. Report the disconnect here instead.
    const old = this.ws;
    const wasOpen = old?.readyState === 1;
    if (old && old.readyState <= 1) {
      try { old.close(); } catch {}
    }
    this.cleanup();
    if (wasOpen) this.emitStatus({ connected: false });
  }

  private cleanup() {
    this.stopStatusPolling();

    this.ws = null;
    this.connecting = false;

    // Reject all pending commands
    for (const [, pending] of this.pendingAcks) {
      pending.reject("Disconnected");
    }
    this.pendingAcks.clear();
  }

  // -------------------------
  // Status Events
  // -------------------------

  onStatus(cb: StatusListener) {
    this.statusListeners.push(cb);
    cb(this.status);
    return () => {
      this.statusListeners = this.statusListeners.filter(l => l !== cb);
    };
  }

  private emitStatus(update: Partial<RobotStatus>) {
    const prev = this.status;

    // One-shot fetches when the controller signals a repository change
    if (update.lastPointUpdate        !== undefined && update.lastPointUpdate        !== prev.lastPointUpdate)        this.getPoints().catch(() => {});
    if (update.lastToolUpdate         !== undefined && update.lastToolUpdate         !== prev.lastToolUpdate)         this.getTools().catch(() => {});
    if (update.lastLocalUpdate        !== undefined && update.lastLocalUpdate        !== prev.lastLocalUpdate)        this.getLocals().catch(() => {});
    if (update.lastBuiltProgramUpdate !== undefined && update.lastBuiltProgramUpdate !== prev.lastBuiltProgramUpdate) this.getBuiltPrograms().catch(() => {});
    if (update.lastProgramUpdate      !== undefined && update.lastProgramUpdate      !== prev.lastProgramUpdate)      this.getPrograms().catch(() => {});
    if (update.lastGridUpdate         !== undefined && update.lastGridUpdate         !== prev.lastGridUpdate)         this.getGrids().catch(() => {});
    if (update.lastStackUpdate        !== undefined && update.lastStackUpdate        !== prev.lastStackUpdate)        this.getStacks().catch(() => {});
    {
      const u = update as Record<string, unknown>, pr = prev as Record<string, unknown>;
      if (u.lastConveyorUpdate !== undefined && u.lastConveyorUpdate !== pr.lastConveyorUpdate) this.getConveyors().catch(() => {});
    }

    const next = { ...prev, ...update };

    // Keep the previous value for any object/list field that is deep-equal to it: each poll parses
    // fresh copies (programs, plugins, the relay board…). Without this an unchanged `relay` object
    // counted as a change on every poll, so the whole app re-rendered 10× a second even with the
    // robot idle; and a tick that only moves the arm handed every program-list consumer a "new" list.
    const nextRec = next as Record<string, unknown>, prevRec = prev as Record<string, unknown>;
    for (const key of Object.keys(update)) {
      const nv = nextRec[key], pv = prevRec[key];
      if (nv !== pv && nv !== null && pv !== null && typeof nv === "object" && typeof pv === "object"
          && JSON.stringify(nv) === JSON.stringify(pv)) {
        nextRec[key] = pv;
      }
    }

    // Skip listener calls when nothing meaningful changed — prevents unnecessary React re-renders
    // while the robot is idle between poll ticks.
    if (this.statusEq(prev, next)) return;

    this.status = next;
    this.statusListeners.forEach(cb => cb(this.status));
  }

  private statusEq(a: RobotStatus, b: RobotStatus): boolean {
    // Non-primitive fields that require deep comparison (emitStatus already keeps the old
    // reference for any deep-equal object, so equal values short-circuit on `===` below)
    const NON_PRIMITIVE: ReadonlySet<keyof RobotStatus> = new Set(['programs', 'backgroundPrograms', 'plugins', 'jointReferenced']);

    // Compare over the union of all keys so newly added fields are never silently skipped
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof RobotStatus>;
    for (const key of keys) {
      const av = a[key], bv = b[key];
      if (av === bv) continue;
      if (NON_PRIMITIVE.has(key)) {
        if (JSON.stringify(av) !== JSON.stringify(bv)) return false;
      } else {
        if (av !== bv) return false;
      }
    }
    return true;
  }

  onPoints(cb: PointsListener) {
    const unsub = this.pointsTopic.on(cb);
    cb(this.points);
    return unsub;
  }

  private emitPoints() {
    this.pointsTopic.emit(this.points);
  }

  onTools(cb: ToolsListener) {
    const unsub = this.toolsTopic.on(cb);
    cb(this.tools);
    return unsub;
  }

  private emitTools() {
    this.toolsTopic.emit(this.tools);
  }

  onLocals(cb: LocalsListener) {
    const unsub = this.localsTopic.on(cb);
    cb(this.locals);
    return unsub;
  }

  private emitLocals() {
    this.localsTopic.emit(this.locals);
  }

  onBuiltPrograms(cb: BuiltProgramsListener) {
    const unsub = this.builtProgramsTopic.on(cb);
    cb(this.builtPrograms);
    return unsub;
  }

  private emitBuiltPrograms() {
    this.builtProgramsTopic.emit(this.builtPrograms);
  }

  onProgramImages(cb: ProgramImagesListener) {
    const unsub = this.programImagesTopic.on(cb);
    cb(this.programImages);
    return unsub;
  }

  private emitProgramImages() {
    this.programImagesTopic.emit(this.programImages);
  }

  onIoDevices(cb: IoDevicesListener) {
    const unsub = this.ioDevicesTopic.on(cb);
    cb(this.ioDevices);
    return unsub;
  }

  private emitIoDevices() {
    this.ioDevicesTopic.emit(this.ioDevices);
  }

  onSerialDevices(cb: SerialDevicesListener) {
    const unsub = this.serialDevicesTopic.on(cb);
    cb(this.serialDevices);
    return unsub;
  }

  private emitSerialDevices() {
    this.serialDevicesTopic.emit(this.serialDevices);
  }

  onRelayIO(cb: RelayIOListener) {
    const unsub = this.relayIOTopic.on(cb);
    cb(this.relayIO);
    return unsub;
  }

  private emitRelayIO() {
    this.relayIOTopic.emit(this.relayIO);
  }

  onAuxAxis(cb: AuxAxisListener) {
    const unsub = this.auxAxisTopic.on(cb);
    cb(this.auxAxis);
    return unsub;
  }

  private emitAuxAxis() {
    this.auxAxisTopic.emit(this.auxAxis);
  }

  onCameras(cb: CamerasListener) {
    const unsub = this.camerasTopic.on(cb);
    cb(this.cameras);
    return unsub;
  }

  private emitCameras() {
    this.camerasTopic.emit(this.cameras);
  }

  onGrids(cb: GridsListener) {
    const unsub = this.gridsTopic.on(cb);
    cb(this.grids);
    return unsub;
  }

  private emitGrids() {
    this.gridsTopic.emit(this.grids);
  }

  private decodeGrids(data: any) {
    if (!data.grids) { this.grids = []; this.emitGrids(); return; }
    let parsed: any[];
    try { parsed = JSON.parse(data.grids); }
    catch { this.grids = []; this.emitGrids(); return; }
    if (!Array.isArray(parsed)) { this.grids = []; this.emitGrids(); return; }
    this.grids = parsed as Grid[];
    this.emitGrids();
  }

  onStacks(cb: StacksListener) {
    const unsub = this.stacksTopic.on(cb);
    cb(this.stacks);
    return unsub;
  }

  private emitStacks() {
    this.stacksTopic.emit(this.stacks);
  }

  private decodeStacks(data: any) {
    if (!data.stacks) { this.stacks = []; this.emitStacks(); return; }
    let parsed: any[];
    try { parsed = JSON.parse(data.stacks); }
    catch { this.stacks = []; this.emitStacks(); return; }
    if (!Array.isArray(parsed)) { this.stacks = []; this.emitStacks(); return; }
    this.stacks = parsed as RobotStack[];
    this.emitStacks();
  }

  // ── Conveyors ─────────────────────────────────────────────────────────────

  onConveyors(cb: (s: ConveyorsSnapshot) => void) {
    const unsub = this.conveyorsTopic.on(cb);
    cb(this.conveyors);
    return unsub;
  }

  onConveyorStatus(cb: (s: ConveyorStatus[]) => void) {
    const unsub = this.conveyorStatusTopic.on(cb);
    cb(this.conveyorStatus);
    return unsub;
  }

  private setConveyors(next: ConveyorsSnapshot) {
    if (next.supported === this.conveyors.supported
        && JSON.stringify(next.conveyors) === JSON.stringify(this.conveyors.conveyors)) return;
    this.conveyors = next;
    setConveyorNames(next.conveyors);
    this.conveyorsTopic.emit(next);
  }

  // `conveyors` in the status: an array (or a JSON string of one). Only reparse + emit on change.
  private updateConveyorsFromStatus(raw: unknown) {
    if (raw === undefined) return;
    const json = typeof raw === "string" ? raw : JSON.stringify(raw ?? []);
    if (json === this.lastConveyorStatusJson) return;
    this.lastConveyorStatusJson = json;
    this.conveyorStatus = wireList(raw).map(normalizeConveyorStatus).filter((c): c is ConveyorStatus => c !== null);
    this.conveyorStatusTopic.emit(this.conveyorStatus);
    // A conveyor the list doesn't know yet (made elsewhere): refetch, at most every 2 s.
    const known = new Set(this.conveyors.conveyors.map(c => c.id));
    if (this.conveyorStatus.some(c => !known.has(c.id)) && Date.now() > this.conveyorRefetchAt) {
      this.conveyorRefetchAt = Date.now() + 2000;
      this.getConveyors().catch(() => {});
    }
  }

  private decodeTools(data: any) {
    if (!data.tools) { this.tools = []; this.emitTools(); return; }

    let parsed: any[];
    try { parsed = JSON.parse(data.tools); }
    catch { this.tools = []; this.emitTools(); return; }

    if (!Array.isArray(parsed)) { this.tools = []; this.emitTools(); return; }

    this.tools = parsed.map((t: any): Tool => ({
      id:                t.id                ?? t.Id                ?? undefined,
      name:              t.Name              ?? t.name              ?? "",
      description:       t.Description       ?? t.description       ?? "",
      lastUpdatedUnixMs: t.LastUpdatedUnixMs ?? t.lastUpdatedUnixMs ?? 0,
      x:  t.X  ?? t.x  ?? 0,
      y:  t.Y  ?? t.y  ?? 0,
      z:  t.Z  ?? t.z  ?? 0,
      rx: t.RX ?? t.rx ?? 0,
      ry: t.RY ?? t.ry ?? 0,
      rz: t.RZ ?? t.rz ?? 0,
      model: t.model ?? t.Model ?? undefined,
      thumbnail: t.thumbnail ?? t.Thumbnail ?? undefined,
    }));

    this.emitTools();
  }

  private decodeLocals(data: any) {
    if (!data.locals) { this.locals = []; this.emitLocals(); return; }

    let parsed: any[];
    try { parsed = JSON.parse(data.locals); }
    catch { this.locals = []; this.emitLocals(); return; }

    if (!Array.isArray(parsed)) { this.locals = []; this.emitLocals(); return; }

    this.locals = parsed.map((l: any): Local => ({
      id:                l.id                ?? l.Id                ?? undefined,
      name:              l.Name              ?? l.name              ?? "",
      description:       l.Description       ?? l.description       ?? "",
      lastUpdatedUnixMs: l.LastUpdatedUnixMs ?? l.lastUpdatedUnixMs ?? 0,
      x:  l.X  ?? l.x  ?? 0,
      y:  l.Y  ?? l.y  ?? 0,
      z:  l.Z  ?? l.z  ?? 0,
      rx: l.RX ?? l.rx ?? 0,
      ry: l.RY ?? l.ry ?? 0,
      rz: l.RZ ?? l.rz ?? 0,
    }));

    this.emitLocals();
  }

  // -------------------------
  // Messaging
  // -------------------------

  send<T extends object>(data: T) {
    if (!this.ws || !this.isConnected) {
      console.warn("[RobotWS] Not connected, cannot send");;
      return;
    }

    this.ws.send(JSON.stringify(data));
  }

  sendCommand(command: string, params: Record<string, any> = {}, timeoutMs = 10000) {
    if (!this.ws || !this.isConnected) {
      return Promise.reject("Not connected");
    }

    const id =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2);

    const message = {
      type: "Command",
      id,
      command,
      params,
    };

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingAcks.delete(id);
        reject(`Command "${command}" timed out`);
      }, timeoutMs);

      this.pendingAcks.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject:  (reason) => { clearTimeout(timer); reject(reason); },
      });
      this.ws!.send(JSON.stringify(message));
    });
  }

  /**
   * Fire-and-forget command: sends immediately without registering an ack, a
   * promise, or a timeout. For the high-rate jog heartbeat (and StopJog), where a
   * tracked reply per tick is pure overhead — omitting the id means the ack the
   * controller still sends comes back id-less and is ignored by onmessage. No-op
   * when the socket isn't open, so a dropped connection never throws mid-jog.
   */
  private sendCommandNoAck(command: string, params: Record<string, any> = {}) {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: "Command", command, params }));
  }

  onMessage<T = any>(handler: MessageHandler<T>) {
    this.messageHandlers.push(handler);
    return () => {
      this.messageHandlers = this.messageHandlers.filter((h) => h !== handler);
    };
  }

  private startStatusPolling() {
    if (this.statusInterval) return;

    this.statusInterval = setInterval(() => {
      if (this.isConnected) {
        this.getStatus().catch(() => {});
      }
    }, 100);
  }

  private stopStatusPolling() {
    if (this.statusInterval) {
      clearInterval(this.statusInterval);
      this.statusInterval = null;
    }
  }

  get connected() {
    return this.isConnected;
  }

  // -------------------------
  // Available Commands
  // -------------------------

  public getStatus() {
    return this.sendCommand("GetStatus");
  }

  /** Where the robot is, as a program sees it (in the active local frame); null when not connected. */
  public programPosition(): { x: number; y: number; z: number; rx: number; ry: number; rz: number } | null {
    const s = this.status;
    if (!s.connected) return null;
    return { x: s.localX, y: s.localY, z: s.localZ, rx: s.rx, ry: s.ry, rz: s.localRZ };
  }

  public getRobotInfo() {
    return this.sendCommand("GetRobotInfo");
  }

  public getPoints() {
    return this.sendCommand("GetPoints");
  }

  // StopJog and the jog heartbeat go out fire-and-forget: no caller awaits them,
  // and skipping the ack/promise/timeout churn keeps release snappy and the
  // socket clear (the controller's velocity profiler runs continuously with a
  // ~1s watchdog, so these are keep-alives, not per-tick moves).
  public stopJog() {
    this.sendCommandNoAck("StopJog");
  }

  public hardStop() {
    return this.sendCommand("HardStop");
  }

  public jogL({ x = 0, y = 0, z = 0, rz = 0, speed = 100, accel = 100, decel = 100 }: MoveParams) {
    this.sendCommandNoAck("JogL", { X: x, Y: y, Z: z, RZ: rz, Speed: speed, Accel: accel, Decel: decel });
  }

  public jogJ({ x = 0, y = 0, z = 0, rz = 0, speed = 100, accel = 100, decel = 100 }: MoveParams) {
    this.sendCommandNoAck("JogJ", { X: x, Y: y, Z: z, RZ: rz, Speed: speed, Accel: accel, Decel: decel });
  }

  public jogTool({ x = 0, y = 0, z = 0, rz = 0, speed = 100, accel = 100, decel = 100 }: MoveParams) {
    this.sendCommandNoAck("JogTool", { X: x, Y: y, Z: z, RZ: rz, Speed: speed, Accel: accel, Decel: decel });
  }

  public offsetL({ x = 0, y = 0, z = 0, rz = 0, speed = 100, accel = 100, decel = 100 }: MoveParams) {
    return this.sendCommand("OffsetL", { X: x, Y: y, Z: z, RZ: rz, Speed: speed, Accel: accel, Decel: decel });
  }

  public deletePoint(name: string) {
    return this.sendCommand("DeletePoint", { name });
  }

  public editPoint(name: string, fields: {
    newName?: string;
    description?: string;
    x?: number; y?: number; z?: number;
    rx?: number; ry?: number; rz?: number;
  }) {
    return this.sendCommand("EditPoint", { name, ...fields });
  }

  // ── Program cycle ───────────────────────────────────────────────────────────

  public setAvailablePrograms(programs: { name: string; description?: string; image?: string }[]) {
    return this.sendCommand('SetAvailablePrograms', { programs });
  }

  public setProgramStatus(update: {
    programName: string;
    programStatus?: ProgramStatus;
    currentStepNumber?: number;
    maxStepCount?: number;
    stepDescription?: string;
    errorDescription?: string;
    warningDescription?: string;
  }) {
    return this.sendCommand('SetProgramStatus', update);
  }

  public async getProgramImages(): Promise<Record<string, string | null>> {
    const data: any = await this.sendCommand('GetProgramImages');
    this.programImages = data?.images ?? {};
    this.emitProgramImages();
    return this.programImages;
  }

  public async getProgramLogs(
    programName: string,
    start?: number,
    end?: number
  ): Promise<{ programName: string; totalCount: number; start: number; logs: string[] }> {
    const data: any = await this.sendCommand('GetProgramLogs', {
      programName,
      ...(start !== undefined && { start }),
      ...(end   !== undefined && { end }),
    });
    return {
      programName: data?.programName ?? programName,
      totalCount:  data?.totalCount  ?? 0,
      start:       data?.start       ?? 0,
      logs:        Array.isArray(data?.logs) ? data.logs : [],
    };
  }

  public startProgram(
    programName: string,
    programId?: string,
    variables?: Record<string, number | string | boolean>,
  ) {
    // id resolved first (rename-proof), programName as fallback / for external programs.
    // `variables` seeds the program's declared input variables before the run (display pages).
    return this.sendCommand('StartProgram', { programName, programId, variables });
  }

  public stopProgram(programName: string) {
    return this.sendCommand('StopProgram', { programName });
  }

  public resetProgram(programName: string) {
    return this.sendCommand('ResetProgram', { programName });
  }

  public abortProgram(programName: string) {
    return this.sendCommand('AbortProgram', { programName });
  }

  public setSpeedOverride(percent: number) {
    return this.sendCommand('SetSpeedOverride', { percent });
  }

  // ── Tool repository ───────────────────────────────────────────────────────

  public getTools() {
    return this.sendCommand("GetTools");
  }

  public createTool(tool: {
    name: string;
    description?: string;
    x?: number; y?: number; z?: number;
    rx?: number; ry?: number; rz?: number;
  }) {
    return this.sendCommand("CreateTool", { ...tool });
  }

  public editTool(name: string, fields: {
    newName?: string;
    description?: string;
    x?: number; y?: number; z?: number;
    rx?: number; ry?: number; rz?: number;
    /** The tool's 3D model (meshes / mount transform / moving). Omit to leave unchanged. */
    model?: Record<string, unknown> | null;
    /** The tool's thumbnail image as a data URL. Omit to leave unchanged. */
    thumbnail?: string | null;
  }) {
    return this.sendCommand("EditTool", { name, ...fields });
  }

  public deleteTool(name: string) {
    return this.sendCommand("DeleteTool", { name });
  }

  public setActiveTool(name: string) {
    return this.sendCommand("SetActiveTool", { name });
  }

  // ── Local repository ──────────────────────────────────────────────────────

  public getLocals() {
    return this.sendCommand("GetLocals");
  }

  public createLocal(local: {
    name: string;
    description?: string;
    x?: number; y?: number; z?: number;
    rx?: number; ry?: number; rz?: number;
  }) {
    return this.sendCommand("CreateLocal", { ...local });
  }

  public editLocal(name: string, fields: {
    newName?: string;
    description?: string;
    x?: number; y?: number; z?: number;
    rx?: number; ry?: number; rz?: number;
  }) {
    return this.sendCommand("EditLocal", { name, ...fields });
  }

  public deleteLocal(name: string) {
    return this.sendCommand("DeleteLocal", { name });
  }

  public setActiveLocal(name: string) {
    return this.sendCommand("SetActiveLocal", { name });
  }

  // ── Built program repository ──────────────────────────────────────────────

  private decodeBuiltPrograms(data: any) {
    if (!data.programs) { this.builtPrograms = []; this.emitBuiltPrograms(); return; }

    let parsed: any[];
    try { parsed = JSON.parse(data.programs); }
    catch { this.builtPrograms = []; this.emitBuiltPrograms(); return; }

    if (!Array.isArray(parsed)) { this.builtPrograms = []; this.emitBuiltPrograms(); return; }

    this.builtPrograms = parsed as BuiltProgram[];
    this.emitBuiltPrograms();
  }

  public getBuiltPrograms() {
    return this.sendCommand("GetBuiltPrograms");
  }

  // ── Program cycle summaries (behind lastProgramUpdate) ──────────────────────
  // The controller stopped sending the full program list every status poll; it's fetched
  // on connect and whenever lastProgramUpdate changes, then merged with the per-poll
  // `activePrograms` live block so status.programs stays current for running programs.
  private cachedProgramSummaries: ProgramSummary[] = [];
  private lastActivePrograms: any[] = [];

  private mergePrograms(active: any[]): ProgramSummary[] {
    if (!active || active.length === 0) return this.cachedProgramSummaries;
    const byName = new Map<string, any>(active.map((a: any) => [a.name, a]));
    return this.cachedProgramSummaries.map((p: any) => {
      const live = byName.get(p.name);
      return live ? { ...p, ...live } : p;
    });
  }

  private decodePrograms(data: any) {
    let parsed = data.programs;
    if (typeof parsed === "string") { try { parsed = JSON.parse(parsed); } catch { parsed = []; } }
    this.cachedProgramSummaries = Array.isArray(parsed) ? (parsed as ProgramSummary[]) : [];
    // Reflect the refreshed list immediately (overlaying the latest live block) instead of
    // waiting for the next status poll.
    this.emitStatus({ programs: this.mergePrograms(this.lastActivePrograms) });
  }

  public getPrograms() {
    return this.sendCommand("GetPrograms");
  }

  /** The wire shape of a program, shared by SaveBuiltProgram and ValidateBuiltProgram. */
  private builtProgramParams(program: BuiltProgram) {
    return {
      id:                  program.id ?? '',
      name:                program.name,
      description:         program.description,
      steps:               program.steps,
      variables:           program.variables,
      points:              program.points,
      displayPageHtml:     program.displayPageHtml,
      displayPageMode:     program.displayPageMode,
      displayPageLayout:   program.displayPageLayout,
      isRoutine:           program.isRoutine           ?? false,
      isBackground:        program.isBackground        ?? false,
      killBackgroundOnStop: program.killBackgroundOnStop ?? true,
      // Omitted (undefined) when unset, so the controller keeps the stored view.
      editorMode:          program.editorMode,
    };
  }

  public saveBuiltProgram(program: BuiltProgram) {
    return this.sendCommand("SaveBuiltProgram", this.builtProgramParams(program));
  }

  public deleteBuiltProgram(name: string) {
    return this.sendCommand("DeleteBuiltProgram", { name });
  }

  // ── Program-editor services (docs/expressions-and-variables.md) ───────────
  //
  // Newer controller commands. An older controller answers them with
  // ok:false / "unknownCommand", which surfaces here as UnsupportedCommandError
  // so a caller can hide the feature instead of reporting a failure.

  /**
   * Send a command and return its ACK, turning `ok: false` into a thrown error.
   * Works whether sendCommand resolves failed ACKs or rejects them.
   */
  private async request(command: string, params: Record<string, unknown>, timeoutMs?: number): Promise<Record<string, unknown>> {
    let data: unknown;
    try {
      data = await this.sendCommand(command, params, timeoutMs);
    } catch (e) {
      throw toCommandError(command, e);
    }
    const ack = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    if (ack.ok === false) throw toCommandError(command, ack.error);
    return ack;
  }

  /** Check a (possibly unsaved) program. Resolves the problem list; empty = clean. */
  public async validateBuiltProgram(program: BuiltProgram): Promise<ValidationProblem[]> {
    const ack = await this.request("ValidateBuiltProgram", { program: this.builtProgramParams(program) });
    return wireArray(ack.problems).map(normalizeProblem).filter((p): p is ValidationProblem => p !== null);
  }

  /**
   * Evaluate an expression against the named running program (or globals + IO +
   * properties when none). An evaluation error is a normal result (`ok: false`);
   * only an unsupported command or a transport failure throws.
   */
  public async evaluateExpression(expression: string, programName?: string): Promise<ExpressionEvaluation> {
    try {
      const ack = await this.request("EvaluateExpression", programName ? { expression, programName } : { expression });
      const value = typeof ack.value === "number" ? ack.value : Number(ack.value);
      return Number.isFinite(value) && ack.value !== null && ack.value !== undefined
        ? { ok: true, value, isBoolean: ack.isBoolean === true }
        : { ok: false, error: typeof ack.error === "string" && ack.error ? ack.error : "No value" };
    } catch (e) {
      if (e instanceof CommandFailedError) return { ok: false, error: e.message };
      throw e;
    }
  }

  /** Variables, read-only properties, functions and IO names an expression may use. */
  public async getExpressionSymbols(programName?: string): Promise<ExpressionSymbols> {
    const ack = await this.request("GetExpressionSymbols", programName ? { programName } : {});
    return {
      variables: wireArray(ack.variables).filter(isNamed).map(v => ({
        name:         stripSigil(v.name),
        kind:         VARIABLE_KINDS.find(k => k === v.kind) ?? "number",
        elementType:  ELEMENT_TYPES.find(k => k === v.elementType),
        isGlobal:     v.isGlobal === true,
        isPersistent: v.isPersistent === true,
        expression:   typeof v.expression === "string" ? v.expression : undefined,
        value:        typeof v.value === "number" || typeof v.value === "string" || typeof v.value === "boolean" ? v.value : undefined,
      })),
      properties: wireArray(ack.properties).filter(isNamed).map(p => toExpressionProperty(p)),
      functions: wireArray(ack.functions).filter(isNamed).map(f => toExpressionFunction(f)),
      io: wireArray(ack.io).filter(isNamed).map(i => ({
        name: stripSigil(i.name), description: str(i.description),
      })),
      // Newer controllers group plugin symbols per plugin (docs/plugins.md §6).
      plugins: ack.plugins === undefined ? undefined : wireArray(ack.plugins)
        .filter(g => typeof g.id === "string" && g.id.length > 0)
        .map(g => {
          const id = g.id as string;
          return {
            id,
            name: str(g.name) || id,
            running: g.running === true,
            functions: wireArray(g.functions).filter(isNamed).map(f => toExpressionFunction(f, id)),
            properties: wireArray(g.properties).filter(isNamed).map(p => toExpressionProperty(p, id)),
          };
        }),
    };
  }

  // ── Program editor v2 (controller docs/program-language.md) ────────────────
  //
  // GetStepCatalog is real on a current controller. The text-language, prompt and debugger
  // commands are registered but answer "notImplemented" until their packages land, which
  // surfaces as NotImplementedCommandError; an older controller gives UnsupportedCommandError.
  // Either way a caller can fall back (built-in step tables, no text view, no debugger).

  /** Every step type's metadata (category, label, typed fields, text syntax) and the error codes. */
  public async getStepCatalog(): Promise<StepCatalog> {
    const ack = await this.request("GetStepCatalog", {});
    return {
      catalogVersion:  num(ack.catalogVersion, 0),
      languageVersion: num(ack.languageVersion, 0),
      categories:      wireArray(ack.categories) as unknown as StepCatalog["categories"],
      errorCodes:      wireArray(ack.errorCodes) as unknown as StepCatalog["errorCodes"],
      steps:           wireArray(ack.steps) as unknown as StepCatalog["steps"],
      commonFields:    strArray(ack.commonFields),
      legacyFields:    strArray(ack.legacyFields),
    };
  }

  /** A program (possibly unsaved) as SRS text, with the step → line map. */
  public async formatProgramText(program: BuiltProgram, opts: { includeIds?: boolean; includeHeader?: boolean } = {}): Promise<FormatProgramTextResult> {
    // includeHeader adds the `@program {…}` line (name, kind) that a .srs file carries.
    const ack = await this.request("FormatProgramText", {
      program: this.builtProgramParams(program),
      includeIds: opts.includeIds ?? false,
      ...(opts.includeHeader ? { includeHeader: true } : {}),
    });
    return {
      text:            str(ack.text),
      languageVersion: num(ack.languageVersion, 0),
      map:             wireArray(ack.map) as unknown as ProgramTextMapEntry[],
    };
  }

  /**
   * Parse SRS text. With `base` (the current document) the result keeps base's metadata and
   * reconciles step ids against it. `validate` (default true) adds ValidateBuiltProgram
   * problems mapped to lines. A parse error is a normal result (`ok: false`).
   */
  public async parseProgramText(text: string, opts: { base?: BuiltProgram; validate?: boolean } = {}): Promise<ParseProgramTextResult> {
    // Not `request`: its ok:false check would treat "the text has errors" as a failed command.
    let data: unknown;
    try {
      data = await this.sendCommand("ParseProgramText", {
        text,
        ...(opts.base ? { base: this.builtProgramParams(opts.base) } : {}),
        validate: opts.validate ?? true,
      });
    } catch (e) {
      throw toCommandError("ParseProgramText", e);
    }
    const ack = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    return {
      ok:       ack.ok !== false,
      program:  ack.program ? wireProgram(ack.program, opts.base?.name ?? "") : undefined,
      problems: wireArray(ack.problems) as unknown as TextProblem[],
      map:      wireArray(ack.map) as unknown as ProgramTextMapEntry[],
    };
  }

  /** Answer an operator prompt: the pressed button's index and, for an input prompt, the typed value. */
  public async answerPrompt(promptId: string, button: number, value?: string | number): Promise<void> {
    await this.request("AnswerPrompt", value === undefined ? { promptId, button } : { promptId, button, value: String(value) });
  }

  /** Run the paused foreground program's next step, then pause again. */
  public async stepBuiltProgram(): Promise<void> {
    await this.request("StepBuiltProgram", {});
  }

  /** Replace the running foreground program's breakpoints (step ids). */
  public async setBreakpoints(stepIds: string[]): Promise<void> {
    await this.request("SetBreakpoints", { stepIds });
  }

  /** Stored revisions of a program, newest first. */
  public async getBuiltProgramRevisions(name: string): Promise<ProgramRevision[]> {
    const ack = await this.request("GetBuiltProgramRevisions", { name });
    return wireArray(ack.revisions)
      .filter(r => r.id !== undefined && r.id !== null && r.id !== "")
      .map(r => ({
        id:            String(r.id),
        savedUnixMs:   Number(r.savedUnixMs ?? r.id) || 0,
        stepCount:     Number(r.stepCount) || 0,
        variableCount: Number(r.variableCount) || 0,
        note:          typeof r.note === "string" && r.note ? r.note : undefined,
      }))
      .sort((a, b) => b.savedUnixMs - a.savedUnixMs);
  }

  /** The full content of one stored revision. */
  public async getBuiltProgramRevision(name: string, id: string): Promise<BuiltProgram> {
    const ack = await this.request("GetBuiltProgramRevision", { name, id });
    return wireProgram(ack.program, name);
  }

  /**
   * Make a stored revision the current program (the controller records the
   * replaced content as a new revision first). Refreshes the program list and
   * resolves the restored program.
   */
  public async restoreBuiltProgramRevision(name: string, id: string): Promise<BuiltProgram> {
    const ack = await this.request("RestoreBuiltProgramRevision", { name, id });
    this.getBuiltPrograms().catch(() => {});
    return wireProgram(ack.program, name);
  }

  // ── Camera-to-robot calibration (docs/camera-calibration.md) ──────────────
  //
  // All additive: an older controller answers "unknownCommand", which surfaces as
  // UnsupportedCommandError so the UI can hide Calibrate instead of failing.
  // Other failures are CommandFailedError whose message is the contract's error
  // code (noDotsFound, gridNotFound, notEnoughTaught, …).

  /** The saved calibration for a camera, or null when it has none. */
  public async getCameraCalibration(cameraId: string): Promise<CameraCalibration | null> {
    const ack = await this.request("GetCameraCalibration", { cameraId });
    return wireCalibration(ack.calibration);
  }

  public async deleteCameraCalibration(cameraId: string): Promise<void> {
    await this.request("DeleteCameraCalibration", { cameraId });
  }

  /** Grab a frame, detect the dot grid and open a session. */
  public async calibrationStart(cameraId: string, dotPitchMm: number, options: CalibrationDetectOptions = {}): Promise<CalibrationSession> {
    const ack = await this.request("CalibrationStart", { cameraId, dotPitchMm, ...detectParams(options) }, 30000);
    return wireSession(ack);
  }

  /** New frame, same session; taught dots whose index still matches are kept. */
  public async calibrationRedetect(sessionId: string, options: CalibrationDetectOptions = {}): Promise<CalibrationSession> {
    const ack = await this.request("CalibrationRedetect", { sessionId, ...detectParams(options) }, 30000);
    return wireSession(ack, sessionId);
  }

  /** Record the current TCP position for a dot. Resolves the full taught list. */
  public async calibrationTeachDot(sessionId: string, dotIndex: number): Promise<CalibrationTaughtDot[]> {
    const ack = await this.request("CalibrationTeachDot", { sessionId, dotIndex });
    return wireTaught(ack.taught);
  }

  public async calibrationUnteachDot(sessionId: string, dotIndex: number): Promise<CalibrationTaughtDot[]> {
    const ack = await this.request("CalibrationUnteachDot", { sessionId, dotIndex });
    return wireTaught(ack.taught);
  }

  /** Fit sheet → robot from the taught dots; saves it as the camera's calibration unless `save` is false. */
  public async calibrationSolve(sessionId: string, save = true): Promise<CalibrationSolveResult> {
    const ack = await this.request("CalibrationSolve", { sessionId, save });
    const calibration = wireCalibration(ack.calibration);
    if (!calibration) throw new Error("The controller returned no calibration");
    return {
      calibration,
      taughtRmsMm:        num(ack.taughtRmsMm, calibration.taughtRmsMm),
      taughtMaxMm:        num(ack.taughtMaxMm, calibration.taughtMaxMm),
      pitchScaleEstimate: num(ack.pitchScaleEstimate, calibration.pitchScaleEstimate),
      warnings:           strArray(ack.warnings),
    };
  }

  /** Map a normalized image point to robot X/Y/Z via a saved calibration (cameraId) or a solved session. */
  public async calibrationPredict(source: { cameraId: string } | { sessionId: string }, u: number, v: number): Promise<CalibrationRobotPoint> {
    const ack = await this.request("CalibrationPredict", { ...source, u, v });
    const robot = wirePoint(parseMaybeJson(ack.robot));
    if (!robot) throw new Error("The controller returned no prediction");
    return robot;
  }

  public async calibrationDiscard(sessionId: string): Promise<void> {
    await this.request("CalibrationDiscard", { sessionId });
  }

  /** Absolute URL for a server-relative path such as a session's `imageUrl`. */
  public calibrationImageUrl(imageUrl: string): string | null {
    if (/^https?:\/\//i.test(imageUrl)) return imageUrl;
    const base = this.httpBaseUrl();
    return base ? `${base}${imageUrl.startsWith("/") ? "" : "/"}${imageUrl}` : null;
  }

  /** Straight-line move to a Cartesian target (same wire shape the jog page's type-a-position move sends). */
  public moveL(target: { x: number; y: number; z: number; rz: number }, speed?: number) {
    return this.sendCommand("MoveL", { X: target.x, Y: target.y, Z: target.z, RZ: target.rz, Speed: speed });
  }

  // ── Grid repository ───────────────────────────────────────────────────────

  public getGrids() {
    return this.sendCommand("GetGrids");
  }

  public saveGrid(grid: Grid) {
    return this.sendCommand("SaveGrid", {
      id:            grid.id,
      name:          grid.name,
      description:    grid.description ?? "",
      basePointName: grid.basePointName,
      basePointId:   grid.basePointId ?? "",
      rowOffsetX:    grid.rowOffsetX,
      rowOffsetY:    grid.rowOffsetY,
      rowOffsetZ:    grid.rowOffsetZ,
      colOffsetX:    grid.colOffsetX,
      colOffsetY:    grid.colOffsetY,
      colOffsetZ:    grid.colOffsetZ,
      rowCount:      grid.rowCount,
      colCount:      grid.colCount,
      rotation:      grid.rotation,
      method:        grid.method ?? "",
      rowSide:       grid.rowSide ?? "",
      corners:       grid.corners ?? [],
    });
  }

  public deleteGrid(id: string) {
    return this.sendCommand("DeleteGrid", { id });
  }

  public getStacks() {
    return this.sendCommand("GetStacks");
  }

  public saveStack(stack: RobotStack) {
    return this.sendCommand("SaveStack", {
      id:            stack.id,
      name:          stack.name,
      basePointName: stack.basePointName,
      offsetX:       stack.offsetX,
      offsetY:       stack.offsetY,
      offsetZ:       stack.offsetZ,
      maxCount:      stack.maxCount,
    });
  }

  public deleteStack(id: string) {
    return this.sendCommand("DeleteStack", { id });
  }

  // ── Conveyor tracking (controller docs/conveyor-tracking.md) ────────────────
  // Newer controllers only: an older one answers UnsupportedCommandError, which getConveyors
  // records as `supported: false` so the Conveyors pages can say so instead of failing.

  public async getConveyors(): Promise<Conveyor[]> {
    try {
      const ack = await this.request("GetConveyors", {});
      const list = wireList(ack.conveyors).map(normalizeConveyor).filter(c => c.id);
      this.setConveyors({ conveyors: list, supported: true });
      return list;
    } catch (e) {
      if (isUnsupportedCommand(e)) this.setConveyors({ conveyors: [], supported: false });
      throw e;
    }
  }

  /** Save (an empty id creates one). Resolves the saved conveyor, with its id. */
  public async saveConveyor(conveyor: Conveyor): Promise<Conveyor> {
    const ack = await this.request("SaveConveyor", { conveyor: conveyorToWire(conveyor) });
    let raw: unknown = ack.conveyor;
    if (typeof raw === "string") { try { raw = JSON.parse(raw); } catch { raw = null; } }
    const saved = raw ? normalizeConveyor(raw) : { ...conveyor };
    this.getConveyors().catch(() => {});
    return saved;
  }

  public async deleteConveyor(id: string): Promise<void> {
    await this.request("DeleteConveyor", { id });
    this.getConveyors().catch(() => {});
  }

  /** Software trigger: add a part whose X in the conveyor frame is `offsetMm` right now. */
  public async conveyorAddPart(id: string, offsetMm: number): Promise<string | null> {
    const ack = await this.request("ConveyorAddPart", { id, offsetMm });
    return ack.partId != null ? String(ack.partId) : null;
  }

  public async conveyorClearQueue(id: string): Promise<void> {
    await this.request("ConveyorClearQueue", { id });
  }

  /** `manual` sources only. */
  public async conveyorSetTravel(id: string, travelMm: number): Promise<void> {
    await this.request("ConveyorSetTravel", { id, travelMm });
  }

  /** The current TCP + belt travel, for calibration. */
  public async conveyorSample(id: string): Promise<ConveyorSample> {
    return normalizeConveyorSample(await this.request("ConveyorSample", { id }));
  }

  /** A calibration proposal from ≥ 2 samples of one belt mark (not saved). */
  public async conveyorCalibrate(
    id: string,
    samples: { x: number; y: number; z: number; travelMm: number }[],
    sensorSample?: { x: number; y: number; z: number; travelMm: number; latchTravelMm: number },
  ): Promise<ConveyorCalibration> {
    const params: Record<string, unknown> = { id, samples };
    if (sensorSample) params.sensorSample = sensorSample;
    return normalizeConveyorCalibration(await this.request("ConveyorCalibrate", params));
  }

  public saveProgramImage(name: string, imageBase64: string) {
    return this.sendCommand("SaveBuiltProgramImage", { name, image: imageBase64 })
      .then(() => this.getProgramImages().catch(() => {}));
  }

  /**
   * Run a built program. The debug options (run from a step, breakpoints, step mode) are sent
   * only when given; a controller without the debugger refuses them (NotImplementedCommandError
   * through `executeBuiltProgramDebug`) rather than running from the top.
   */
  public executeBuiltProgram(name: string, options?: ExecuteOptions) {
    const debug = debugParams(options);
    return this.sendCommand("ExecuteBuiltProgram", debug ? { name, ...debug } : { name });
  }

  /** executeBuiltProgram with debug options, rejecting with a typed error when refused. */
  public async executeBuiltProgramDebug(name: string, options: ExecuteOptions): Promise<void> {
    await this.request("ExecuteBuiltProgram", { name, ...(debugParams(options) ?? {}) });
  }

  /**
   * "Run Again" for a Complete program: reset it, then start it. Built programs
   * run in the controller's executor; external programs are flagged to start.
   * One place for the sequence so every page behaves identically.
   */
  public runProgramAgain(name: string, isBuilt: boolean) {
    this.resetProgram(name).catch(() => {});
    return isBuilt
      ? this.executeBuiltProgram(name).catch(() => {})
      : this.startProgram(name).catch(() => {});
  }

  public stopBuiltProgram(name: string) {
    return this.sendCommand("StopBuiltProgram", { name });
  }

  public startBackgroundProgram(name: string, programId?: string) {
    // Controller reads ProgramActionParams (programName/programId); id is resolved first (rename-proof).
    return this.sendCommand("StartBackgroundProgram", { programName: name, programId });
  }

  public stopBackgroundProgram(name: string, programId?: string) {
    // Same params as Start: id first (rename-proof), then name.
    return this.sendCommand("StopBackgroundProgram", { programName: name, programId });
  }

  /**
   * One poll's worth of monitored state: scalar values, plus display images as name and
   * revision. Both come back together because they are one round-trip on the controller
   * and the monitor wants them on the same tick.
   *
   * `images` carries no bytes — fetch those with getProgramVariableImage when a revision
   * changes. Older controllers omit the key entirely, which reads as no images.
   */
  public async getProgramVariables(name: string): Promise<{
    variables: ProgramVariableSnapshot[];
    images: ProgramImageSnapshot[];
  }> {
    const data = await this.sendCommand("GetProgramVariables", { name }) as any;
    return {
      variables: Array.isArray(data?.variables) ? data.variables : [],
      images:    Array.isArray(data?.images)    ? data.images    : [],
    };
  }

  /** The base64 bytes of one display image variable. "" when there is nothing to show. */
  public async getProgramVariableImage(name: string, variable: string): Promise<string> {
    const data = await this.sendCommand("GetProgramVariableImage", { name, variable }) as any;
    return typeof data?.image === "string" ? data.image : "";
  }

  // ── STB4100 (Robot IO Board) ───────────────────────────────────────────────

  /** output: 1-4, value: true/false */
  public setSTBOutput(output: number, value: boolean) {
    return this.sendCommand("SetSTBOutput", { pin: output, value });
  }

  // ── Nano IO ────────────────────────────────────────────────────────────────

  public getIO() {
    return this.sendCommand("GetIO");
  }

  public setIoOutput(deviceId: string, pin: number, value: boolean) {
    return this.sendCommand("SetIoOutput", { deviceId, pin, value });
  }

  public setNeoPixel(deviceId: string, pin: number, colors: NeoPixelColor[]) {
    return this.sendCommand("SetNeoPixel", { deviceId, pin, colors });
  }

  public renameIoPin(deviceId: string, pin: number, name: string) {
    return this.sendCommand("RenameIoPin", { deviceId, pin, name })
      .then(() => this.getIO().catch(() => {}));
  }

  public configureIoPin(deviceId: string, pin: number, type: string, pixelCount = 8) {
    return this.sendCommand("ConfigureIoPin", { deviceId, pin, type, pixelCount })
      .then(() => this.getIO().catch(() => {}));
  }

  // ── Load cell (HX711) ──────────────────────────────────────────────────────

  /** Configure a Nano pin pair as an HX711 load cell (dtPin = data, sckPin = clock). */
  public configureLoadCell(deviceId: string, dtPin: number, sckPin: number, unit = "g") {
    return this.sendCommand("ConfigureLoadCell", { deviceId, dtPin, sckPin, unit })
      .then(() => this.getIO().catch(() => {}));
  }

  /** Zero the load cell — capture its current raw reading as the tare offset. */
  public tareLoadCell(deviceId: string, pin: number) {
    return this.sendCommand("TareLoadCell", { deviceId, pin })
      .then(() => this.getIO().catch(() => {}));
  }

  /** Second calibration point: with a known weight on the cell, derive counts-per-gram. */
  public calibrateLoadCell(deviceId: string, pin: number, knownGrams: number) {
    return this.sendCommand("CalibrateLoadCell", { deviceId, pin, knownGrams })
      .then(() => this.getIO().catch(() => {}));
  }

  public setLoadCellUnit(deviceId: string, pin: number, unit: string) {
    return this.sendCommand("SetLoadCellUnit", { deviceId, pin, unit })
      .then(() => this.getIO().catch(() => {}));
  }

  // ── Generic serial devices ───────────────────────────────────────────────────

  /** List physical serial ports with descriptive info + whether each is already in use. */
  public async listSerialPorts(): Promise<SerialPortInfo[]> {
    const d: any = await this.sendCommand("ListSerialPorts");
    return Array.isArray(d?.ports) ? (d.ports as SerialPortInfo[]) : [];
  }

  /** Fetch the configured serial devices; also refreshes the local store + emits. */
  public async getSerialDevices(): Promise<SerialDeviceState[]> {
    const d: any = await this.sendCommand("GetSerialDevices");
    let list: SerialDeviceState[] = [];
    if (typeof d?.serialDevices === "string") {
      try { const p = JSON.parse(d.serialDevices); if (Array.isArray(p)) list = p as SerialDeviceState[]; } catch { /* keep [] */ }
    } else if (Array.isArray(d?.serialDevices)) {
      list = d.serialDevices as SerialDeviceState[];
    }
    this.serialDevices = list;
    this.lastSerialDevicesJson = JSON.stringify(list);
    this.emitSerialDevices();
    return list;
  }

  /** Create a serial device on a chosen port. Returns the new device id. */
  public async addSerialDevice(cfg: SerialDeviceConfigInput): Promise<string> {
    const d: any = await this.sendCommand("AddSerialDevice", cfg as any);
    this.getSerialDevices().catch(() => {});
    // The controller returns the new id as "deviceId" (not "id"): the WS ack envelope keys on the
    // message id and merges the payload over it, so an "id" key would clobber the ack's message id.
    return typeof d?.deviceId === "string" ? d.deviceId : "";
  }

  public removeSerialDevice(id: string) {
    return this.sendCommand("RemoveSerialDevice", { id })
      .then(() => this.getSerialDevices().catch(() => {}));
  }

  public setSerialDeviceConfig(cfg: SerialDeviceConfigInput & { id: string }) {
    return this.sendCommand("SetSerialDeviceConfig", cfg as any)
      .then(() => this.getSerialDevices().catch(() => {}));
  }

  /**
   * Send a command to a serial device: a saved command (`commandId`) or raw `text`.
   * When `expectReply`, the controller blocks up to `replyTimeoutMs` for reply lines.
   */
  public async sendSerialCommand(
    id: string,
    opts: { commandId?: string; text?: string; expectReply?: boolean; replyTimeoutMs?: number },
  ): Promise<{ ok: boolean; reply: string; lines: string[]; error?: string }> {
    const d: any = await this.sendCommand("SendSerialCommand", { id, ...opts });
    return {
      ok: !!d?.ok,
      reply: typeof d?.reply === "string" ? d.reply : "",
      lines: Array.isArray(d?.lines) ? (d.lines as string[]) : [],
      error: typeof d?.error === "string" ? d.error : undefined,
    };
  }

  /** Manually open/close the device's serial port. */
  public setSerialDeviceConnected(id: string, connected: boolean) {
    return this.sendCommand("SetSerialDeviceConnected", { id, connected })
      .then(() => this.getSerialDevices().catch(() => {}));
  }

  // ── IO value history + recordings ────────────────────────────────────────────

  /** Stable history channel key for a load cell (rename-proof: nano id + DT pin). */
  public ioChannelForLoadCell(deviceId: string, pin: number): string {
    return `io/${deviceId}/${pin}`;
  }

  /** WebSocket URL for a channel's live sample stream (backfills the last `windowMs`, then streams). */
  public ioHistoryWsUrl(channelKey: string, windowMs: number): string | null {
    if (!this.url) return null;
    const base = this.url.replace(/\/control$/, "");
    return `${base}/io/history/ws?channel=${encodeURIComponent(channelKey)}&window=${Math.round(windowMs)}`;
  }

  /**
   * Open the live sample stream for one channel. `onBatch` is called with each arriving batch
   * (oldest-first). Auto-reconnects until the returned close function is called.
   */
  public openIoHistoryStream(
    channelKey: string,
    windowMs: number,
    onBatch: (samples: IoSample[]) => void,
  ): () => void {
    const url = this.ioHistoryWsUrl(channelKey, windowMs);
    if (!url) return () => {};
    let closed = false;
    let ws: WebSocket | null = null;
    let retry: any;
    const open = () => {
      if (closed) return;
      try {
        ws = new WebSocket(url);
        ws.onmessage = (ev: any) => {
          try {
            const msg = JSON.parse(typeof ev.data === "string" ? ev.data : "");
            if (msg && Array.isArray(msg.samples) && msg.samples.length) onBatch(msg.samples as IoSample[]);
          } catch { /* ignore a malformed frame */ }
        };
        ws.onclose = () => { ws = null; if (!closed) retry = setTimeout(open, 1000); };
        ws.onerror = () => { try { ws?.close(); } catch { /* noop */ } };
      } catch { if (!closed) retry = setTimeout(open, 1000); }
    };
    open();
    return () => { closed = true; clearTimeout(retry); try { ws?.close(); } catch { /* noop */ } ws = null; };
  }

  private normIoWindow(w: any, channelKey = ""): IoHistoryWindow {
    return {
      channelKey: w?.channelKey ?? channelKey,
      unit:       w?.unit ?? "g",
      fromUnixMs: w?.fromUnixMs ?? 0,
      toUnixMs:   w?.toUnixMs ?? 0,
      samples:    Array.isArray(w?.samples) ? w.samples : [],
    };
  }

  public async getIoHistoryConfig(): Promise<{ maxRetentionMs: number }> {
    const d: any = await this.sendCommand("GetIoHistoryConfig");
    return { maxRetentionMs: d?.maxRetentionMs ?? 600_000 };
  }

  public setIoHistoryRetention(maxRetentionMs: number) {
    return this.sendCommand("SetIoHistoryRetention", { maxRetentionMs });
  }

  public async getIoHistoryWindow(
    channelKey: string, fromUnixMs?: number, toUnixMs?: number, maxPoints?: number,
  ): Promise<IoHistoryWindow> {
    const d: any = await this.sendCommand("GetIoHistoryWindow", {
      channelKey,
      ...(fromUnixMs != null && { fromUnixMs }),
      ...(toUnixMs   != null && { toUnixMs }),
      ...(maxPoints  != null && { maxPoints }),
    });
    return this.normIoWindow(d?.window, channelKey);
  }

  public async startIoRecording(channelKey: string, name?: string): Promise<IoRecordingMeta> {
    const d: any = await this.sendCommand("StartIoRecording", { channelKey, ...(name != null && { name }) });
    return d?.recording as IoRecordingMeta;
  }

  public async stopIoRecording(id: string): Promise<IoRecordingMeta> {
    const d: any = await this.sendCommand("StopIoRecording", { id });
    return d?.recording as IoRecordingMeta;
  }

  public async listIoRecordings(): Promise<IoRecordingMeta[]> {
    const d: any = await this.sendCommand("ListIoRecordings");
    return Array.isArray(d?.recordings) ? d.recordings : [];
  }

  public async getIoRecordingWindow(
    id: string, fromUnixMs?: number, toUnixMs?: number, maxPoints?: number,
  ): Promise<{ window: IoHistoryWindow; recording: IoRecordingMeta | null }> {
    const d: any = await this.sendCommand("GetIoRecordingWindow", {
      id,
      ...(fromUnixMs != null && { fromUnixMs }),
      ...(toUnixMs   != null && { toUnixMs }),
      ...(maxPoints  != null && { maxPoints }),
    });
    return { window: this.normIoWindow(d?.window), recording: d?.recording ?? null };
  }

  public async saveIoRecording(id: string): Promise<IoRecordingMeta> {
    const d: any = await this.sendCommand("SaveIoRecording", { id });
    return d?.recording as IoRecordingMeta;
  }

  public deleteIoRecording(id: string) {
    return this.sendCommand("DeleteIoRecording", { id });
  }

  public setRobotIdentity(fields: { robotName?: string; robotType?: string }) {
    return this.sendCommand("SetRobotIdentity", fields);
  }

  public restartController() {
    return this.sendCommand("RestartController");
  }

  public updateController() {
    return this.sendCommand("Update");
  }

  public getRobotConfig(): Promise<{
    robotType: string;
    homingSpeed: number;
    j1HomeOffsetDeg: number;
    verticalHomePosition: number;
    horizontalHomePosition: number;
    verticalHomingDirection: number;
    horizontalHomingDirection: number;
    j1HomingDirection: number;
    j4HomeOffsetDeg: number;
    m1Direction: number;
    m2Direction: number;
    m3Direction: number;
    m4Direction: number;
    enableStbCard: boolean;
    enableIoDevices: boolean;
    enableRelayCard: boolean;
    enableAuxAxis: boolean;
    enableCameras: boolean;
    jogSlowSpeed: number;
    jogNormalSpeed: number;
    jogFastSpeed: number;
    astroStepsPerRevM1: number;
    astroStepsPerRevM2: number;
    astroStepsPerRevM3: number;
    astroStepsPerRevM4: number;
    astroGearRatioM1: number;
    astroGearRatioM2: number;
    astroGearRatioM3: number;
    astroGearRatioM4: number;
    astroJoint1GearRatio: number;
    astroJoint4GearRatio: number;
    astroCoreXyPulleyPcdMm: number;
    /** ASTRO axis lengths the 3D model is drawn with (docs/cell-package.md §3.1); absent on older controllers. */
    astroVerticalTravelMm?: number;
    astroRadialTravelMm?: number;
    cncStepsPerRevX: number;
    cncStepsPerRevY: number;
    cncStepsPerRevZ: number;
    cncStepsPerRevRZ: number;
    cncMmPerRevX: number;
    cncMmPerRevY: number;
    cncMmPerRevZ: number;
    cncDegPerRevRZ: number;
    cncXHomePosition: number;
    cncYHomePosition: number;
    cncZHomePosition: number;
    cncRzHomePosition: number;
    cncXHomingDirection: number;
    cncYHomingDirection: number;
    cncZHomingDirection: number;
    gcodeSpindleOutputType: string;
    gcodeSpindleOutputPin: number;
    gcodeCoolantOutputType: string;
    gcodeCoolantOutputPin: number;
    joint4Separate?: boolean;
    gcodeAxisDeviceId?: string;
    gcodeAxisIndex?: number;
    gcodeAxisMaxSpeed?: number;
    gcodeAxisAccel?: number;
    gcodeRapidSpeed: number;
    gcodeDefaultFeed: number;
    gcodeArcToleranceMm: number;
    gcodeStreamTcpPort: number;
    gcodeStreamTcpEnabled: boolean;
    jointLimitsEnabled: boolean;
    joint1Min: number | null;
    joint1Max: number | null;
    joint2Min: number | null;
    joint2Max: number | null;
    joint3Min: number | null;
    joint3Max: number | null;
    joint4Min: number | null;
    joint4Max: number | null;
    /** Speed profile of program / point moves (homing and jogging stay trapezoid); absent on older controllers. */
    motionProfile?: "trapezoid" | "scurve";
    /** S-curve smoothness 1–100 %, used when no jerk is set. */
    scurveSmoothness?: number;
    /** Absolute S-curve jerk limit (units/s³); null = derived from the smoothness. */
    scurveJerk?: number | null;
  }> {
    return this.sendCommand("GetRobotConfig") as any;
  }

  public setRobotConfig(fields: {
    robotType?: string;
    motionDriver?: "STB4100" | "SerialStepper";
    homingSpeed?: number;
    j1HomeOffsetDeg?: number;
    verticalHomePosition?: number;
    horizontalHomePosition?: number;
    verticalHomingDirection?: number;
    horizontalHomingDirection?: number;
    j1HomingDirection?: number;
    j4HomeOffsetDeg?: number;
    enableStbCard?: boolean;
    enableIoDevices?: boolean;
    enableRelayCard?: boolean;
    enableAuxAxis?: boolean;
    enableCameras?: boolean;
    jogSlowSpeed?: number;
    jogNormalSpeed?: number;
    jogFastSpeed?: number;
    astroStepsPerRevM1?: number;
    astroStepsPerRevM2?: number;
    astroStepsPerRevM3?: number;
    astroStepsPerRevM4?: number;
    astroGearRatioM1?: number;
    astroGearRatioM2?: number;
    astroGearRatioM3?: number;
    astroGearRatioM4?: number;
    astroJoint1GearRatio?: number;
    astroJoint4GearRatio?: number;
    astroCoreXyPulleyPcdMm?: number;
    astroVerticalTravelMm?: number;
    astroRadialTravelMm?: number;
    cncStepsPerRevX?: number;
    cncStepsPerRevY?: number;
    cncStepsPerRevZ?: number;
    cncStepsPerRevRZ?: number;
    cncMmPerRevX?: number;
    cncMmPerRevY?: number;
    cncMmPerRevZ?: number;
    cncDegPerRevRZ?: number;
    cncXHomePosition?: number;
    cncYHomePosition?: number;
    cncZHomePosition?: number;
    cncRzHomePosition?: number;
    cncXHomingDirection?: number;
    cncYHomingDirection?: number;
    cncZHomingDirection?: number;
    gcodeSpindleOutputType?: string;
    gcodeSpindleOutputPin?: number;
    gcodeCoolantOutputType?: string;
    gcodeCoolantOutputPin?: number;
    /** Joint 4 turns a table instead of the tool. */
    joint4Separate?: boolean;
    /** The auxiliary axis A turns in G-code; "" = the robot. */
    gcodeAxisDeviceId?: string;
    gcodeAxisIndex?: number;
    gcodeAxisMaxSpeed?: number;
    gcodeAxisAccel?: number;
    gcodeRapidSpeed?: number;
    gcodeDefaultFeed?: number;
    gcodeArcToleranceMm?: number;
    gcodeStreamTcpPort?: number;
    gcodeStreamTcpEnabled?: boolean;
    jointLimitsEnabled?: boolean;
    joint1Min?: number | null;
    joint1Max?: number | null;
    joint2Min?: number | null;
    joint2Max?: number | null;
    joint3Min?: number | null;
    joint3Max?: number | null;
    joint4Min?: number | null;
    joint4Max?: number | null;
    motionProfile?: "trapezoid" | "scurve";
    scurveSmoothness?: number;
    /** null clears it (the jerk is then derived from the smoothness). */
    scurveJerk?: number | null;
  }) {
    return this.sendCommand("SetRobotConfig", fields);
  }

  /**
   * Reset configuration to defaults. `"motorSetup"` resets only steps/rev + gear ratios;
   * `"all"` resets every motion/tuning setting (robot type and device toggles are kept).
   * Resolves the controller's resulting config so the caller can refresh without re-fetching.
   */
  public resetRobotConfig(section: "motorSetup" | "all" = "all") {
    return this.sendCommand("ResetRobotConfig", { section });
  }

  // ── Joint-limit fault recovery ─────────────────────────────────────────────

  /** Acknowledge and clear a latched joint-limit fault (also exits bypass). */
  public clearFault() {
    return this.sendCommand("ClearFault");
  }

  /** Enter/exit recovery bypass so a faulted robot can be jogged back into range. */
  public setLimitBypass(enable: boolean) {
    return this.sendCommand("SetLimitBypass", { enable });
  }

  // ── Manual joint homing ────────────────────────────────────────────────────

  /**
   * Declare one joint to be at a known value right now — manual homing of a single joint, no
   * motion. joint: 0=J1/X, 1=Horizontal/Y, 2=Vertical/Z, 3=J4/RZ. Refused while moving/homing.
   */
  public setJointPosition(joint: number, value: number) {
    return this.sendCommand("SetJointPosition", { joint, value });
  }

  /** Zero a joint — shorthand for setJointPosition(joint, 0). */
  public zeroJoint(joint: number) {
    return this.setJointPosition(joint, 0);
  }

  // ── Aux Axis ───────────────────────────────────────────────────────────────

  public getAuxState() {
    return this.sendCommand("GetAuxState");
  }

  public getAuxConfig() {
    return this.sendCommand("GetAuxConfig");
  }

  public jogAux(params: {
    deviceId?: string;
    axis: number;
    velocity: number;
    accel?: number;
    decel?: number;
  }) {
    return this.sendCommand("JogAux", {
      deviceId: params.deviceId ?? "AUX_STEPPER_001",
      axis:     params.axis,
      velocity: params.velocity,
      accel:    params.accel  ?? 3200,
      decel:    params.decel  ?? 5000,
    });
  }

  public stopAux(deviceId?: string, axis?: number, params?: { decel?: number; immediate?: boolean }) {
    return this.sendCommand("StopAux", {
      deviceId:  deviceId ?? "AUX_STEPPER_001",
      axis,
      decel:     params?.decel     ?? 5000,
      immediate: params?.immediate ?? false,
    });
  }

  public moveAux(
    deviceId: string,
    axis: number,
    steps: number,
    velocity?: number,
    accel?: number,
    decel?: number,
  ) {
    return this.sendCommand("MoveAux", {
      deviceId,
      axis,
      steps,
      velocity: velocity ?? 800,
      accel:    accel    ?? 3200,
      decel:    decel    ?? 5000,
    });
  }

  public setAuxPosition(deviceId: string, axis: number, steps: number) {
    return this.sendCommand("SetAuxPosition", { deviceId, axis, steps });
  }

  public setAuxAxisConfig(params: {
    deviceId: string;
    axisIndex: number;
    name: string;
    stepsPerRev: number;
    invertDirection: boolean;
    axisType: string;
    gearRatio: number;
    mmPerRev: number;
    role?: string;
    actionDistance?: number;
    actionVelocity?: number;
    gripperOpenMm?: number;
    gripperClosedMm?: number;
    gripperOpenTimeSec?: number;
    gripperCloseTimeSec?: number;
    gripperAccel?: number;
    gripperOverTravelMm?: number;
    siloPitchMm?: number;
    siloCapacity?: number;
    siloClearanceMm?: number;
    siloHomeOverTravelMm?: number;
    siloHomeSpeed?: number;
  }) {
    return this.sendCommand("SetAuxAxisConfig", params);
  }

  /** Silo role (controller docs/aux-silo.md). Acks after the motion finishes (Home / Present /
   *  Refill) with `{ siloCount, siloHomed }`, so the timeout outlasts the controller's own
   *  120 s move limit (it then answers `siloTimeout`). */
  public siloAction(deviceId: string, axis: number, action: "Home" | "Present" | "Refill" | "SetCount", count?: number) {
    return this.sendCommand("SiloAction", { deviceId, axis, action, ...(count != null ? { count } : {}) }, 130000);
  }

  public enableAux(deviceId: string, enable: boolean) {
    return this.sendCommand("EnableAux", { deviceId, enable });
  }

  // ── Cameras ────────────────────────────────────────────────────────────────

  public getCameras() {
    return this.sendCommand("GetCameras");
  }

  public addCamera(params: {
    name: string;
    deviceIndex: number;
    enabled?: boolean;
    width?: number;
    height?: number;
    targetFps?: number;
  } & CameraSourceParams) {
    return this.sendCommand("AddCamera", {
      name:        params.name,
      deviceIndex: params.deviceIndex,
      enabled:     params.enabled     ?? true,
      width:       params.width       ?? 640,
      height:      params.height      ?? 480,
      targetFps:   params.targetFps   ?? 15,
      ...cameraSourceParams(params),
    });
  }

  public removeCamera(id: string) {
    return this.sendCommand("RemoveCamera", { id });
  }

  public setCameraConfig(params: {
    id: string;
    name: string;
    deviceIndex: number;
    enabled: boolean;
    width: number;
    height: number;
    targetFps: number;
  } & CameraSourceParams) {
    const {
      sourceType, url, username, password, transport,
      host, port, stream, codec, decoder, ffmpegPath, hwaccel,
      ...rest
    } = params;
    return this.sendCommand("SetCameraConfig", {
      ...rest,
      ...cameraSourceParams({ sourceType, url, username, password, transport, host, port, stream, codec, decoder, ffmpegPath, hwaccel }),
    });
  }

  /** Add a "phone" camera the phone then pushes frames into over {@link cameraIngestUrl}. Returns its id. */
  /** Reuse (or create) a "phone" camera with this name and return its id — idempotent across toggles. */
  public async addPhoneCamera(name: string): Promise<string> {
    const existing = (await this.listCameraStates()).find(c => c.name === name && c.sourceType === "phone");
    if (existing) return existing.id;
    await this.addCamera({ name, deviceIndex: 0, sourceType: "phone" });
    // AddCamera doesn't echo the id; read it back from the refreshed list by matching the name.
    const after = await this.listCameraStates();
    return [...after].reverse().find(c => c.name === name && c.sourceType === "phone")?.id ?? "";
  }

  /** The id of the "phone" camera with this name, or "" — a read-only lookup (never creates one). */
  public async findPhoneCamera(name: string): Promise<string> {
    return (await this.listCameraStates()).find(c => c.name === name && c.sourceType === "phone")?.id ?? "";
  }

  private async listCameraStates(): Promise<CameraState[]> {
    const data: any = await this.sendCommand("GetCameras");
    try { return JSON.parse(data?.cameras ?? "[]") as CameraState[]; } catch { return []; }
  }

  // ── Phone data devices (native; readable as $device.<id>.<channel>) ──────────

  /** Current data devices and their latest channel values. */
  public async getDevices(): Promise<DeviceState[]> {
    const data: any = await this.sendCommand("GetDevices");
    try { return JSON.parse(data?.devices ?? "[]") as DeviceState[]; } catch { return []; }
  }

  /** Create a data device; returns its id (the controller assigns one). */
  public async addDevice(name: string, enabled = true): Promise<string> {
    const data: any = await this.sendCommand("AddDevice", { name, enabled });
    return typeof data?.id === "string" ? data.id : "";
  }

  public removeDevice(id: string) {
    return this.sendCommand("RemoveDevice", { id });
  }

  public setDeviceConfig(id: string, patch: { name?: string; enabled?: boolean; providerConfig?: string }) {
    return this.sendCommand("SetDeviceConfig", { id, ...patch });
  }


  /**
   * Open a stream URL, or log into a Sofia (DVRIP/XMeye) camera, once on the
   * controller and grab one frame (docs/network-cameras.md). A failed test
   * (`ok: false`, error code) is a result, not an exception; an older
   * controller throws UnsupportedCommandError.
   */
  public async testCameraSource(params: {
    sourceType?: "network";
    url: string;
    username?: string;
    password?: string;
    transport?: CameraTransport;
    timeoutMs?: number;
  } | {
    sourceType: "sofia";
    host: string;
    port?: number;
    username?: string;
    password?: string;
    stream?: CameraStream;
    codec?: CameraCodec;
    decoder?: CameraDecoder;
    ffmpegPath?: string;
    timeoutMs?: number;
  }): Promise<CameraSourceTestResult> {
    const timeoutMs = params.timeoutMs ?? 8000;
    const wire: Record<string, unknown> = { timeoutMs };
    if (params.sourceType === "sofia") {
      wire.sourceType = "sofia";
      wire.host       = params.host;
      if (params.port != null) wire.port = params.port;
      if (params.username)     wire.username   = params.username;
      if (params.password)     wire.password   = params.password;
      if (params.stream)       wire.stream     = params.stream;
      if (params.codec)        wire.codec      = params.codec;
      if (params.decoder)      wire.decoder    = params.decoder;
      if (params.ffmpegPath)   wire.ffmpegPath = params.ffmpegPath;
    } else {
      wire.url = params.url;
      if (params.username)  wire.username  = params.username;
      if (params.password)  wire.password  = params.password;
      if (params.transport) wire.transport = params.transport;
    }
    const failed = (error: string): CameraSourceTestResult => ({ ok: false, width: 0, height: 0, openMs: 0, firstFrameMs: 0, error });
    try {
      // Give the controller its own open timeout plus headroom before the socket gives up.
      const ack = await this.request("TestCameraSource", wire, timeoutMs + 5000);
      return {
        ok:              true,
        width:           num(ack.width),
        height:          num(ack.height),
        openMs:          num(ack.openMs),
        firstFrameMs:    num(ack.firstFrameMs),
        loginMs:         ack.loginMs         !== undefined ? num(ack.loginMs) : undefined,
        detectedCodec:   ack.detectedCodec   !== undefined ? (ack.detectedCodec as "h264" | "hevc" | "unknown") : undefined,
        firstFrameBytes: ack.firstFrameBytes !== undefined ? num(ack.firstFrameBytes) : undefined,
      };
    } catch (e) {
      if (e instanceof CommandFailedError) return failed(e.message || "openFailed");
      throw e;
    }
  }

  public async getCameraResolutions(deviceIndex: number): Promise<{ width: number; height: number }[]> {
    try {
      const data: any = await this.sendCommand("GetCameraResolutions", { deviceIndex }, 30000);
      if (!data.resolutions) return [];
      return JSON.parse(data.resolutions) as { width: number; height: number }[];
    } catch {
      return [];
    }
  }

  /** Build the HTTP base URL from the current WebSocket URL (ws:// → http://). */
  public httpBaseUrl(): string | null {
    if (!this.url) return null;
    return this.url.replace(/^ws:/, 'http:').replace(/\/control$/, '');
  }

  public cameraWsUrl(id: string): string | null {
    if (!this.url) return null;
    return this.url.replace(/\/control$/, '') + `/camera/${id}/ws`;
  }

  /** WebSocket a phone connects to push JPEG frames IN for a "phone" camera. */
  public cameraIngestUrl(id: string): string | null {
    if (!this.url) return null;
    return this.url.replace(/\/control$/, '') + `/camera/${encodeURIComponent(id)}/ingest`;
  }

  /** WebSocket a phone connects to negotiate a WebRTC H.264 stream for a "phone" camera. */
  public cameraWebrtcUrl(id: string): string | null {
    if (!this.url) return null;
    return this.url.replace(/\/control$/, '') + `/camera/${encodeURIComponent(id)}/webrtc`;
  }

  /** WebSocket a phone connects to push data-channel values IN for a device. */
  public deviceIngestUrl(id: string): string | null {
    if (!this.url) return null;
    return this.url.replace(/\/control$/, '') + `/devices/${encodeURIComponent(id)}/ingest`;
  }

  /**
   * URL of a plugin's custom-GUI entry page (served by the controller). Points at the entry
   * file itself (e.g. `…/plugins/<id>/ui/index.html`), not the `…/ui/` directory — the bare
   * `…/ui` path is the UI WebSocket, so a directory URL collides with it. Relative assets +
   * `ui-bridge.js` resolve against the entry's folder, and the bridge derives the socket URL from it.
   */
  public pluginUiUrl(id: string, entry: string): string | null {
    const base = this.httpBaseUrl();
    if (!base) return null;
    return `${base}/plugins/${encodeURIComponent(id)}/${entry.replace(/^\/+/, '')}`;
  }

  /** Invoke a plugin UI action without the UI socket (the embedded GUI uses its own socket instead). */
  public invokePluginAction(id: string, action: string, args?: Record<string, unknown>): Promise<any> {
    return this.sendCommand('InvokePluginAction', { id, action, args: args ?? {} });
  }

  /** Calls an expression function `id.name(args)` and returns its numeric result. */
  public async callPluginFunction(id: string, name: string, args: number[]): Promise<number> {
    const data: any = await this.sendCommand('CallPluginFunction', { id, name, args });
    return typeof data?.value === 'number' ? data.value : Number(data?.value);
  }

  /** Runs a plugin step once (for testing from the plugin page) and returns its outputs map. */
  public async runPluginStep(id: string, stepId: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    const data: any = await this.sendCommand('RunPluginStep', { id, stepId, params });
    return (data?.outputs ?? {}) as Record<string, unknown>;
  }

  public cameraSnapshotUrl(id: string): string | null {
    const base = this.httpBaseUrl();
    return base ? `${base}/camera/${id}/snapshot` : null;
  }

  // ── Vision programs ────────────────────────────────────────────────────────

  /** How many vision programs there are, without their images and settings (which run to megabytes). */
  public async getVisionProgramCount(): Promise<number> {
    const data: any = await this.sendCommand('GetVisionPrograms', { summary: true });
    try { return JSON.parse(data?.programs ?? '[]').length; } catch { return 0; }
  }

  public async getVisionPrograms(): Promise<{ programs: VisionProgram[]; runningIds: string[] }> {
    const data: any = await this.sendCommand('GetVisionPrograms');
    let programs: VisionProgram[] = [];
    // Normalized so a program saved in the old zone format (dropped, not converted) still opens.
    try { programs = (JSON.parse(data?.programs ?? '[]') as Partial<VisionProgram>[]).map(normalizeVisionProgram); } catch { }
    return { programs, runningIds: data?.runningIds ?? [] };
  }

  public async saveVisionProgram(program: VisionProgram): Promise<{ id: string; lastUpdatedUnixMs: number }> {
    return this.sendCommand('SaveVisionProgram', program) as any;
  }

  public deleteVisionProgram(id: string) {
    return this.sendCommand('DeleteVisionProgram', { id });
  }

  public startVision(id: string) {
    return this.sendCommand('StartVision', { id });
  }

  public stopVision(id: string) {
    return this.sendCommand('StopVision', { id });
  }

  /**
   * Resolved XY toolpath of the CNC block currently executing on the robot —
   * origin anchor and runtime variables applied. Null when no block is active.
   */
  public async getCncToolpath(): Promise<{ programName: string; paths: number[][]; holes: { x: number; y: number }[] } | null> {
    const data: any = await this.sendCommand('GetCncToolpath', {});
    return data?.toolpath ?? null;
  }

  public async getVisionResult(id: string): Promise<VisionResult | null> {
    const data: any = await this.sendCommand('GetVisionResult', { id });
    if (!data?.result) return null;
    try {
      const r = JSON.parse(data.result) as VisionResult;
      // A result in the old per-inspection shape (an older controller) carries no tool list.
      return Array.isArray(r?.tools) ? r : null;
    } catch { return null; }
  }

  /**
   * Captures the pose a fixture tool finds on the current frame as its reference (the teach pose
   * dependent tools' regions are stored against). Returns the pose, or null when nothing was found.
   */
  public async setVisionToolReference(programId: string, toolId: string): Promise<Pose | null> {
    // Uses the program's latest result and saves the program with the new reference.
    const data: any = await this.sendCommand('SetVisionToolReference', { programId, toolId });
    const ref = data?.reference;
    if (!ref) return null;
    try { return (typeof ref === 'string' ? JSON.parse(ref) : ref) as Pose; } catch { return null; }
  }

  /**
   * Teaches a contourMatch / patternMatch tool its template from the program's latest camera
   * frame inside the tool's region. The controller saves the template on the program — re-read
   * the program to get it. Returns the controller's one-line summary of what was taught.
   */
  public async teachVisionTool(programId: string, toolId: string): Promise<string | null> {
    const data: any = await this.sendCommand('TeachVisionTool', { programId, toolId });
    return data?.taught ?? null;
  }

  /**
   * Cuts a template from `image` (a data URL / base64 frame) inside `region` — e.g. a rotated
   * rectangle drawn round the part, whose angle becomes the pattern's 0° — without changing or
   * saving the program. Returns the template (to store in params.template) and a preview PNG
   * (base64) with its outlines drawn.
   */
  public async previewVisionTeach(programId: string, toolId: string, image: string, region: Region)
    : Promise<{ template: Record<string, unknown> | null; preview: string | null; taught: string | null }> {
    const data: any = await this.sendCommand('TeachVisionTool', { programId, toolId, image, region, preview: true });
    let template: Record<string, unknown> | null = null;
    try { template = data?.template ? (typeof data.template === 'string' ? JSON.parse(data.template) : data.template) : null; } catch { template = null; }
    return { template, preview: data?.preview ?? null, taught: data?.taught ?? null };
  }

  /** One tool's result drawn over its own input layer (a debug view), as a JPEG. */
  public visionToolDebugUrl(programId: string, toolId: string): string | null {
    const base = this.httpBaseUrl();
    return base && programId ? `${base}/vision/${programId}/tool/${encodeURIComponent(toolId)}/debug` : null;
  }

  /** A JPEG of an image layer on the current frame, after its filters up to index `upTo` (inclusive). */
  public visionLayerPreviewUrl(programId: string, layerId: string, upTo?: number): string | null {
    const base = this.httpBaseUrl();
    if (!base || !programId) return null;
    return `${base}/vision/${programId}/layer/${encodeURIComponent(layerId)}` + (upTo != null ? `?upTo=${upTo}` : '');
  }

  public visionWsUrl(id: string): string | null {
    if (!this.url) return null;
    return this.url.replace(/\/control$/, '') + `/vision/${id}/ws`;
  }

  public visionSnapshotUrl(id: string): string | null {
    const base = this.httpBaseUrl();
    return base ? `${base}/vision/${id}/snapshot` : null;
  }

  public visionAnnotatedUrl(id: string): string | null {
    const base = this.httpBaseUrl();
    return base ? `${base}/vision/${id}/annotated` : null;
  }

  public programVisionSnapshotUrl(visionProgramId: string): string | null {
    const base = this.httpBaseUrl();
    return base ? `${base}/program-vision-snapshot/${visionProgramId}` : null;
  }

  public setRelay(relay: number, value: boolean) {
    // Optimistic update — reflect the change immediately before the server confirms
    if (this.relayIO) {
      const relays = [...(this.relayIO.relays ?? [false, false, false, false])];
      relays[relay - 1] = value;
      this.relayIO = { ...this.relayIO, relays };
      this.emitRelayIO();
    }
    return this.sendCommand("SetRelay", { relay, value });
  }

  public renameRelay(relay: number, name: string) {
    // Optimistic update
    if (this.relayIO) {
      const names = [...(this.relayIO.names ?? ["Relay 1", "Relay 2", "Relay 3", "Relay 4"])];
      names[relay - 1] = name;
      this.relayIO = { ...this.relayIO, names };
      this.emitRelayIO();
    }
    // Refresh from the controller's config afterwards — without this a save
    // with the relay board disconnected looked like it did nothing.
    return this.sendCommand("RenameRelay", { relay, name })
      .then((v) => { this.getIO().catch(() => {}); return v; });
  }

  // ── DXF files ──────────────────────────────────────────────────────────────

  public async listDxfFiles(): Promise<string[]> {
    const base = this.httpBaseUrl();
    if (!base) throw new Error('Not connected');
    const res = await fetch(`${base}/dxf`);
    if (!res.ok) throw new Error(`listDxfFiles: ${res.status}`);
    return res.json();
  }

  public async uploadDxfFile(name: string, content: string): Promise<void> {
    const base = this.httpBaseUrl();
    if (!base) throw new Error('Not connected');
    const res = await fetch(`${base}/dxf?name=${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: content,
    });
    if (!res.ok) throw new Error(`uploadDxfFile: ${res.status}`);
  }

  public async getDxfFile(name: string): Promise<string> {
    const base = this.httpBaseUrl();
    if (!base) throw new Error('Not connected');
    const res = await fetch(`${base}/dxf/${encodeURIComponent(name)}`);
    if (!res.ok) throw new Error(`getDxfFile: ${res.status}`);
    return res.text();
  }

  public async deleteDxfFile(name: string): Promise<void> {
    const base = this.httpBaseUrl();
    if (!base) throw new Error('Not connected');
    const res = await fetch(`${base}/dxf/${encodeURIComponent(name)}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(`deleteDxfFile: ${res.status}`);
  }

  public dxfFileUrl(name: string): string | null {
    const base = this.httpBaseUrl();
    return base ? `${base}/dxf/${encodeURIComponent(name)}` : null;
  }

  // ── G-code files + streaming ────────────────────────────────────────────────

  public async listGcodeFiles(): Promise<string[]> {
    const base = this.httpBaseUrl();
    if (!base) throw new Error('Not connected');
    const res = await fetch(`${base}/gcode`);
    if (!res.ok) throw new Error(`listGcodeFiles: ${res.status}`);
    return res.json();
  }

  public async uploadGcodeFile(name: string, content: string): Promise<void> {
    const base = this.httpBaseUrl();
    if (!base) throw new Error('Not connected');
    const res = await fetch(`${base}/gcode?name=${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: content,
    });
    if (!res.ok) throw new Error(`uploadGcodeFile: ${res.status}`);
  }

  public async getGcodeFile(name: string): Promise<string> {
    const base = this.httpBaseUrl();
    if (!base) throw new Error('Not connected');
    const res = await fetch(`${base}/gcode/${encodeURIComponent(name)}`);
    if (!res.ok) throw new Error(`getGcodeFile: ${res.status}`);
    return res.text();
  }

  public async deleteGcodeFile(name: string): Promise<void> {
    const base = this.httpBaseUrl();
    if (!base) throw new Error('Not connected');
    const res = await fetch(`${base}/gcode/${encodeURIComponent(name)}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(`deleteGcodeFile: ${res.status}`);
  }

  /** WebSocket URL for the G-code stream — send lines as text, receive ok/error lines. */
  public gcodeStreamWsUrl(): string | null {
    if (!this.url) return null;
    return this.url.replace(/\/control$/, '') + '/gcode/stream';
  }

  /** Reads G-code without moving anything: a stored file (`name`) or text still being written. */
  public checkGcode(source: { name?: string; text?: string; /** Also answer the path in 3D. */ path?: boolean } & GcodeZeroFields & GcodeAxisFields): Promise<GcodeCheck> {
    return this.sendCommand('ValidateGcodeFile', source) as any;
  }

  // ── Plugins (docs/plugins.md §7, §9) ───────────────────────────────────────

  private pluginList(ack: Record<string, unknown>): PluginSummary[] {
    return Array.isArray(ack.plugins) ? (ack.plugins as PluginSummary[]) : [];
  }

  public async getPlugins(): Promise<PluginSummary[]> {
    return this.pluginList(await this.request("GetPlugins", {}));
  }

  public async getPlugin(id: string): Promise<PluginDetail> {
    const ack = await this.request("GetPlugin", { id });
    return ack.plugin as PluginDetail;
  }

  public async getPluginContributions(): Promise<PluginContributions> {
    const ack = await this.request("GetPluginContributions", {});
    return {
      steps:      Array.isArray(ack.steps)      ? ack.steps      as PluginContributions["steps"]      : [],
      functions:  Array.isArray(ack.functions)  ? ack.functions  as PluginContributions["functions"]  : [],
      properties: Array.isArray(ack.properties) ? ack.properties as PluginContributions["properties"] : [],
    };
  }

  public async setPluginEnabled(id: string, enabled: boolean): Promise<PluginSummary> {
    return (await this.request("SetPluginEnabled", { id, enabled })).plugin as PluginSummary;
  }

  public async startPlugin(id: string): Promise<PluginSummary> {
    return (await this.request("StartPlugin", { id })).plugin as PluginSummary;
  }

  public async stopPlugin(id: string): Promise<PluginSummary> {
    return (await this.request("StopPlugin", { id })).plugin as PluginSummary;
  }

  public async restartPlugin(id: string): Promise<PluginSummary> {
    return (await this.request("RestartPlugin", { id })).plugin as PluginSummary;
  }

  /** Throws PluginConfigError (with `field`) when the controller answers `badConfig`. */
  public async setPluginConfig(id: string, config: PluginConfigValues): Promise<PluginSummary> {
    try {
      return (await this.request("SetPluginConfig", { id, config })).plugin as PluginSummary;
    } catch (e) {
      throw toPluginConfigError(e);
    }
  }

  public async getPluginLogs(id: string, start?: number, end?: number): Promise<PluginLogPage> {
    const ack = await this.request("GetPluginLogs", {
      id,
      ...(start !== undefined && { start }),
      ...(end   !== undefined && { end }),
    });
    return {
      id,
      totalCount: typeof ack.totalCount === "number" ? ack.totalCount : 0,
      start:      typeof ack.start === "number" ? ack.start : 0,
      logs:       Array.isArray(ack.logs) ? ack.logs as string[] : [],
    };
  }

  public async clearPluginLogs(id: string): Promise<void> {
    await this.request("ClearPluginLogs", { id });
  }

  public async uninstallPlugin(id: string): Promise<void> {
    await this.request("UninstallPlugin", { id });
  }

  public async reloadPlugins(): Promise<PluginSummary[]> {
    return this.pluginList(await this.request("ReloadPlugins", {}));
  }

  public async rotatePluginToken(id: string): Promise<PluginDetail> {
    return (await this.request("RotatePluginToken", { id })).plugin as PluginDetail;
  }

  /** The `ws://` address an `external` plugin connects to. */
  public pluginWsUrl(): string | null {
    if (!this.url) return null;
    return this.url.replace(/\/control$/, '') + '/plugin';
  }

  /**
   * Upload a plugin zip (`POST /plugins/install`). `fileUri` is a picker URI
   * (file:// / content:// on native, blob: or data: on web); the bytes are read
   * with fetch(uri).blob(). Rejects with PluginInstallError carrying the
   * controller's 400 `code` (badZip | badManifest | idExists) and `message`.
   */
  public async installPluginZip(fileUri: string, opts: { replace?: boolean } = {}): Promise<{ id: string; plugin: PluginSummary }> {
    const base = this.httpBaseUrl();
    if (!base) throw new Error('Not connected');
    const blob = await (await fetch(fileUri)).blob();
    const res = await fetch(`${base}/plugins/install${opts.replace ? '?replace=true' : ''}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/zip' },
      body: blob,
    });
    let body: any = null;
    try { body = await res.json(); } catch { /* non-JSON error body */ }
    if (!res.ok) {
      throw new PluginInstallError(
        typeof body?.error === 'string' ? body.error : `http${res.status}`,
        typeof body?.message === 'string' && body.message ? body.message : `Install failed (${res.status})`,
      );
    }
    return { id: body?.id ?? body?.plugin?.id ?? '', plugin: body?.plugin as PluginSummary };
  }
}

// ── Plugin errors ────────────────────────────────────────────────────────────

/** HTTP install failure; `code` is the controller's `error` (badZip / badManifest / idExists). */
export class PluginInstallError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = "PluginInstallError";
  }
}

/** SetPluginConfig rejected with `badConfig`; `field` names the offending key when given. */
export class PluginConfigError extends Error {
  constructor(public readonly code: string, message: string, public readonly field?: string) {
    super(message);
    this.name = "PluginConfigError";
  }
}

// The controller reports ok:false as an `error` code plus optional `message`/`field`;
// sendCommand rejects with just the `error` string, so the field name is recovered
// from the text when the controller encodes it ("badConfig: samples", "badConfig (samples)",
// "badConfig: ... field 'samples'").
function toPluginConfigError(e: unknown): unknown {
  if (!(e instanceof CommandFailedError)) return e;
  const text = e.message;
  const field =
    /field\W+['"]?([A-Za-z0-9_]+)/i.exec(text)?.[1] ??
    /badConfig\W+([A-Za-z0-9_]+)/.exec(text)?.[1];
  return new PluginConfigError(/badConfig/i.test(text) ? "badConfig" : "failed", text, field);
}

// ── Wire helpers for the program-editor commands ─────────────────────────────

/** The controller does not know the command (an older build). Hide the feature. */
export class UnsupportedCommandError extends Error {
  constructor(public readonly command: string) {
    super(`${command} is not supported by this controller`);
    this.name = "UnsupportedCommandError";
  }
}

/** The controller ran the command and reported `ok: false` with this message. */
export class CommandFailedError extends Error {
  constructor(public readonly command: string, message: string) {
    super(message);
    this.name = "CommandFailedError";
  }
}

/**
 * The controller knows the command but its behaviour has not landed yet (`notImplemented: …`).
 * A subclass of CommandFailedError, so existing catch sites still treat it as a failure.
 */
export class NotImplementedCommandError extends CommandFailedError {
  constructor(command: string, message: string) {
    super(command, message);
    this.name = "NotImplementedCommandError";
  }
}

export function isNotImplementedCommand(e: unknown): e is NotImplementedCommandError {
  return e instanceof NotImplementedCommandError;
}

/** The ExecuteBuiltProgram debug params, or null when none are set. */
function debugParams(o: ExecuteOptions | undefined): Record<string, unknown> | null {
  if (!o) return null;
  const p: Record<string, unknown> = {};
  if (o.startAtStepId) p.startAtStepId = o.startAtStepId;
  if (o.breakpoints && o.breakpoints.length > 0) p.breakpoints = o.breakpoints;
  if (o.stepMode) p.stepMode = true;
  return Object.keys(p).length > 0 ? p : null;
}

export function isUnsupportedCommand(e: unknown): e is UnsupportedCommandError {
  return e instanceof UnsupportedCommandError;
}

// sendCommand's own rejections. Those say nothing about whether the command
// exists, so they stay plain errors rather than CommandFailedError.
const TRANSPORT_FAILURE = /^(Not connected|Command ".*" timed out)$/;

function toCommandError(command: string, reason: unknown): Error {
  if (reason instanceof Error) return reason;
  const text = typeof reason === "string" ? reason : reason == null ? "" : String(reason);
  if (/unknown\s*command/i.test(text)) return new UnsupportedCommandError(command);
  if (/^notImplemented\b/.test(text)) return new NotImplementedCommandError(command, text);
  if (TRANSPORT_FAILURE.test(text)) return new Error(text);
  return new CommandFailedError(command, text || `${command} failed`);
}

const VARIABLE_KINDS = ["number", "boolean", "string", "image", "list", "computed"] as const;
const ELEMENT_TYPES  = ["Number", "Boolean", "Point", "Record"] as const;

type WireRecord = Record<string, unknown>;

/** Arrays may arrive as JSON strings, the way GetBuiltPrograms sends its list. */
function wireArray(v: unknown): WireRecord[] {
  let parsed = v;
  if (typeof v === "string") {
    try { parsed = JSON.parse(v); } catch { return []; }
  }
  return Array.isArray(parsed)
    ? parsed.filter((x): x is WireRecord => !!x && typeof x === "object")
    : [];
}

function isNamed(r: WireRecord): r is WireRecord & { name: string } {
  return typeof r.name === "string" && r.name.length > 0;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/**
 * A `GetExpressionSymbols` function entry. Inside a `plugins[]` group the controller may
 * spell names bare (`tare`, as in the manifest) or qualified (`scale.tare`); both come
 * out qualified so a group's entries insert the same text as the flat `functions` list.
 */
function toExpressionFunction(f: WireRecord & { name: string }, groupId?: string) {
  const pluginId = typeof f.pluginId === "string" && f.pluginId ? f.pluginId : groupId;
  const name = groupId && !f.name.includes(".") ? `${groupId}.${f.name}` : f.name;
  return { name, signature: str(f.signature) || `${name}()`, description: str(f.description), pluginId };
}

/** A `GetExpressionSymbols` property entry; qualified the same way as functions. */
function toExpressionProperty(p: WireRecord & { name: string }, groupId?: string) {
  const pluginId = typeof p.pluginId === "string" && p.pluginId ? p.pluginId : groupId;
  const bare = stripSigil(p.name);
  const name = groupId && !bare.includes(".") ? `${groupId}.${bare}` : bare;
  return { name, description: str(p.description), type: str(p.type), pluginId };
}

/** Symbols are stored without their `$` whichever way the controller spells them. */
const stripSigil = (name: string): string => name.replace(/^\$/, "");

function normalizeProblem(r: WireRecord): ValidationProblem | null {
  const message = str(r.message);
  if (!message) return null;
  // The contract does not pin stepPath's shape; accept a string or an array of segments.
  const path = Array.isArray(r.stepPath) ? r.stepPath.map(String).join(" › ") : str(r.stepPath);
  return {
    stepId:   r.stepId == null ? "" : String(r.stepId),
    stepPath: path,
    field:    str(r.field) || undefined,
    severity: r.severity === "warning" ? "warning" : "error",
    code:     str(r.code),
    message,
  };
}

function wireProgram(v: unknown, fallbackName: string): BuiltProgram {
  let parsed = v;
  if (typeof v === "string") {
    try { parsed = JSON.parse(v); } catch { parsed = null; }
  }
  if (!parsed || typeof parsed !== "object") throw new Error("The controller returned no program");
  const p = parsed as Partial<BuiltProgram>;
  return {
    ...p,
    name:              p.name ?? fallbackName,
    description:       p.description ?? "",
    steps:             Array.isArray(p.steps) ? p.steps : [],
    lastUpdatedUnixMs: p.lastUpdatedUnixMs ?? Date.now(),
  };
}

// ── Wire helpers for the calibration commands ────────────────────────────────

const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
};

const strArray = (v: unknown): string[] => {
  const parsed = parseMaybeJson(v);
  return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
};

/** Objects may arrive as JSON strings, the way GetCameras sends its list. */
function parseMaybeJson(v: unknown): unknown {
  if (typeof v !== "string") return v;
  try { return JSON.parse(v); } catch { return null; }
}

function wirePoint(v: unknown): CalibrationRobotPoint | null {
  if (!v || typeof v !== "object") return null;
  const r = v as WireRecord;
  return { x: num(r.x), y: num(r.y), z: num(r.z) };
}

function wireMatrix(v: unknown): Matrix3 {
  const rows = Array.isArray(v) ? v : [];
  const row = (k: number): [number, number, number] => {
    const r = Array.isArray(rows[k]) ? (rows[k] as unknown[]) : [];
    return [num(r[0], k === 0 ? 1 : 0), num(r[1], k === 1 ? 1 : 0), num(r[2], k === 2 ? 1 : 0)];
  };
  return [row(0), row(1), row(2)];
}

function wireTaught(v: unknown): CalibrationTaughtDot[] {
  return wireArray(v).map(t => ({
    dotIndex: num(t.dotIndex, -1),
    i:        num(t.i),
    j:        num(t.j),
    robot:    wirePoint(t.robot) ?? { x: 0, y: 0, z: 0 },
  })).filter(t => t.dotIndex >= 0);
}

function detectParams(o: CalibrationDetectOptions): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  if (o.minDotAreaPx !== undefined) p.minDotAreaPx = o.minDotAreaPx;
  if (o.maxDotAreaPx !== undefined) p.maxDotAreaPx = o.maxDotAreaPx;
  if (o.darkDots !== undefined) p.darkDots = o.darkDots;
  return p;
}

function wireSession(ack: WireRecord, fallbackSessionId = ""): CalibrationSession {
  const sessionId = str(ack.sessionId) || fallbackSessionId;
  return {
    sessionId,
    imageWidth:  num(ack.imageWidth),
    imageHeight: num(ack.imageHeight),
    dots: wireArray(ack.dots).map(d => ({
      index: num(d.index), i: num(d.i), j: num(d.j), u: num(d.u), v: num(d.v), areaPx: num(d.areaPx),
    })),
    gridRows:  num(ack.gridRows),
    gridCols:  num(ack.gridCols),
    gridRmsPx: num(ack.gridRmsPx),
    warnings:  strArray(ack.warnings),
    imageUrl:  str(ack.imageUrl) || `/calibration/${sessionId}/image`,
    taught:    ack.taught === undefined ? undefined : wireTaught(ack.taught),
  };
}

function wireCalibration(v: unknown): CameraCalibration | null {
  const parsed = parseMaybeJson(v);
  if (!parsed || typeof parsed !== "object") return null;
  const c = parsed as WireRecord;
  const s2r = (c.sheetToRobot && typeof c.sheetToRobot === "object" ? c.sheetToRobot : {}) as WireRecord;
  return {
    cameraId:     str(c.cameraId),
    imageWidth:   num(c.imageWidth),
    imageHeight:  num(c.imageHeight),
    dotPitchMm:   num(c.dotPitchMm),
    pixelToSheet: wireMatrix(c.pixelToSheet),
    sheetToRobot: { cos: num(s2r.cos, 1), sin: num(s2r.sin), tx: num(s2r.tx), ty: num(s2r.ty) },
    pixelToRobot: wireMatrix(c.pixelToRobot),
    planeZ:       num(c.planeZ),
    taughtDots: wireArray(c.taughtDots).map(t => ({
      i: num(t.i), j: num(t.j), u: num(t.u), v: num(t.v),
      robot: wirePoint(t.robot) ?? { x: 0, y: 0, z: 0 },
      residualMm: t.residualMm === undefined ? undefined : num(t.residualMm),
    })),
    gridRows:           num(c.gridRows),
    gridCols:           num(c.gridCols),
    dotCount:           num(c.dotCount),
    gridRmsPx:          num(c.gridRmsPx),
    taughtRmsMm:        num(c.taughtRmsMm),
    taughtMaxMm:        num(c.taughtMaxMm),
    pitchScaleEstimate: num(c.pitchScaleEstimate, 1),
    mirrored:           c.mirrored === true,
    activeTool:         str(c.activeTool),
    calibratedUnixMs:   num(c.calibratedUnixMs),
  };
}


export const robotClient = new RobotConnectService()
// ── Network camera source params (docs/network-cameras.md) ──────────────────

type CameraSourceParams = {
  sourceType?: CameraSourceType;
  url?: string;
  username?: string;
  password?: string;
  transport?: CameraTransport;
  // ── Sofia / DVRIP (XMeye) cameras ──
  host?: string;
  port?: number;
  stream?: CameraStream;
  codec?: CameraCodec;
  decoder?: CameraDecoder;
  ffmpegPath?: string;
  hwaccel?: string;
};

/** Only the fields that were given, so a plain USB add/save stays exactly as before. */
function cameraSourceParams(p: CameraSourceParams): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (p.sourceType  !== undefined) out.sourceType  = p.sourceType;
  if (p.url         !== undefined) out.url         = p.url;
  if (p.username    !== undefined) out.username    = p.username;
  if (p.password    !== undefined) out.password    = p.password;
  if (p.transport   !== undefined) out.transport   = p.transport;
  if (p.host        !== undefined) out.host        = p.host;
  if (p.port        !== undefined) out.port        = p.port;
  if (p.stream      !== undefined) out.stream      = p.stream;
  if (p.codec       !== undefined) out.codec       = p.codec;
  if (p.decoder     !== undefined) out.decoder     = p.decoder;
  if (p.ffmpegPath  !== undefined) out.ffmpegPath  = p.ffmpegPath;
  if (p.hwaccel     !== undefined) out.hwaccel     = p.hwaccel;
  return out;
}
