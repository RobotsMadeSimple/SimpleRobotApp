import type { VisionToolOutput } from "./visionTools";
// ── Nano IO ───────────────────────────────────────────────────────────────────

/** 'Latch' = an aux-card (Uno) input scanned every loop pass that latches the step counts on each edge (conveyor part sensors). */
export type PinType = 'Input' | 'Output' | 'Neopixel' | 'Unconfigured' | 'LoadCell' | 'Latch';

/** Display units for a load cell; grams is the master behind the scenes. */
export type LoadCellUnit = 'g' | 'kg' | 'oz' | 'lb' | 'N';

export type IoPinState = {
  pin: number;
  type: PinType;
  value: boolean;
  /** A latch input (aux card): reads as an input, and its edges latch the step counts. */
  latch?: boolean;
  name: string;
  deviceId: string;
  nanoName: string;
  pixelCount: number;
  // Load cell (type === 'LoadCell') ─ grams is the master; the app converts to `unit` for display.
  sckPin?: number;
  raw?: number;
  grams?: number;
  unit?: LoadCellUnit;
  tareOffset?: number;
  countsPerGram?: number;
  sampleRateHz?: number;
};

// ── Board firmware / capabilities ─────────────────────────────────────────────
// Each serial board (NanoEdgeDevice, AuxStepperDriver) reports its sketch version
// and what it can do. Legacy firmware reports neither: `firmwareVersion` is
// null/"" and `capabilities` is null, and the UI then allows everything.

/** Feature a board's firmware may advertise. */
export type DeviceCapability = 'io' | 'neopixel' | 'loadcell' | 'stepper' | 'pos' | 'latch';

/** The firmware fields shared by IoDeviceState and AuxDeviceState. */
export type DeviceFirmwareInfo = {
  /** Sketch version ("1.1.0"). null or "" = unknown / legacy firmware. */
  firmwareVersion?: string | null;
  /** Features the firmware advertises. null = unknown (legacy firmware). */
  capabilities?: string[] | null;
};

/**
 * True when the board can do `cap`. Unknown capabilities (legacy firmware that
 * doesn't report them) count as supported — the UI only hides features a board
 * has explicitly told us it lacks.
 */
export function deviceSupports(dev: DeviceFirmwareInfo | null | undefined, cap: DeviceCapability): boolean {
  const caps = dev?.capabilities;
  if (caps == null) return true;
  return caps.includes(cap);
}

/** True when the board reported a firmware version (i.e. not legacy firmware). */
export function hasKnownFirmware(dev: DeviceFirmwareInfo | null | undefined): boolean {
  return !!dev?.firmwareVersion;
}

/** "fw 1.1.0", or "fw unknown" for legacy firmware. */
export function firmwareLabel(dev: DeviceFirmwareInfo | null | undefined): string {
  return hasKnownFirmware(dev) ? `fw ${dev!.firmwareVersion}` : 'fw unknown';
}

export type IoDeviceState = DeviceFirmwareInfo & {
  id: string;
  name: string;
  connected: boolean;
  pins: IoPinState[];
};

/**
 * The identifier-safe form of a nano or pin name for use in an expression symbol.
 *
 * Expression identifiers are `[A-Za-z0-9_]` only, so a nano named "Arduino Nano" with a pin
 * "Load Cell" cannot be typed as `$io.Arduino Nano.Load Cell`. The controller publishes every
 * IO value under the raw name AND, when the name holds other characters, an alias with every
 * run of such characters replaced by one `_` (`io.Arduino_Nano.Load_Cell`). This mirrors that
 * rule exactly, so a symbol the app composes resolves on the controller.
 */
export function ioSymbolName(name: string): string {
  return name.replace(/[^A-Za-z0-9_]+/g, "_");
}

/** The `$io.<nano>.<pin>` expression symbol for an IO pin — a load cell reads in grams. */
export function ioPinSymbol(nanoName: string, pinName: string): string {
  return `$io.${ioSymbolName(nanoName)}.${ioSymbolName(pinName)}`;
}

export type NeoPixelColor = { r: number; g: number; b: number };

// ── Generic serial device ───────────────────────────────────────────────────────
// A user-defined device on one fixed serial port (no ID? auto-discovery). The user picks an
// unused port, sets baud/framing, defines named commands, and can send commands (named or raw)
// from a console and from a program step. Wire shapes mirror the controller's SerialDeviceState.

/** System.IO.Ports.Parity names (JSON string enum). */
export type SerialParity = 'None' | 'Odd' | 'Even' | 'Mark' | 'Space';
/** System.IO.Ports.StopBits names (JSON string enum). */
export type SerialStopBits = 'One' | 'Two' | 'OnePointFive';
/** Terminator appended to each sent payload. `none` sends the payload raw. */
export type SerialLineEnding = 'lf' | 'crlf' | 'cr' | 'none';

/** One line in the device console buffer. `tx` = sent, `rx` = received. */
export type SerialLineEntry = { dir: 'tx' | 'rx'; text: string };

/** A named command a serial device can send. `payload` supports `{{expr}}` at send time. */
export type SerialCommandDef = {
  id: string;
  name: string;
  payload: string;
  expectReply?: boolean;
  replyTimeoutMs?: number;
};

/**
 * Serialized serial-device state (camelCase) — carried in GetStatus `serialDevices` and returned
 * by GetSerialDevices. The config fields (dataBits/parity/stopBits/writeLineEnding/autoConnect)
 * are included so the detail screen's Edit area can pre-fill without a separate config fetch.
 */
export type SerialDeviceState = {
  id: string;
  name: string;
  portName: string;
  baudRate: number;
  connected: boolean;
  /** Rolling console buffer, newest LAST, cap 100. */
  recentLines: SerialLineEntry[];
  commands: SerialCommandDef[];
  dataBits?: number;
  parity?: SerialParity;
  stopBits?: SerialStopBits;
  writeLineEnding?: SerialLineEnding;
  autoConnect?: boolean;
};

/** Fields accepted by AddSerialDevice / SetSerialDeviceConfig (all optional on the wire). */
export type SerialDeviceConfigInput = {
  name?: string;
  portName?: string;
  baudRate?: number;
  dataBits?: number;
  parity?: SerialParity;
  stopBits?: SerialStopBits;
  writeLineEnding?: SerialLineEnding;
  autoConnect?: boolean;
  commands?: SerialCommandDef[];
};

/** One entry from ListSerialPorts — a physical port with descriptive info and current use. */
export type SerialPortInfo = {
  portName: string;
  description?: string;
  manufacturer?: string;
  vid?: string;
  pid?: string;
  serialNumber?: string;
  inUse: boolean;
  /** Name/role of the device currently claiming the port, when known. */
  usedBy?: string;
};

// ── IO value history / recordings ──────────────────────────────────────────────
// Mirrors the controller History models. A channel is addressed by a stable key
// (`io/<deviceId>/<pin>` for load cells). Short sample keys keep high-rate batches small.

/** One timestamped sample: t = unix ms, v = value (grams for a load cell), r = raw reading. */
export type IoSample = { t: number; v: number; r: number };

export type IoRecordingMeta = {
  id: string;
  channelKey: string;
  name: string;
  unit: LoadCellUnit;
  label: string;
  startUnixMs: number;
  endUnixMs?: number | null;
  sampleCount: number;
  active: boolean;
  saved: boolean;
};

export type IoHistoryWindow = {
  channelKey: string;
  unit: LoadCellUnit;
  fromUnixMs: number;
  toUnixMs: number;
  samples: IoSample[];
};

// ── Aux Axis ──────────────────────────────────────────────────────────────────

export type AuxAxisChannelState = {
  axisIndex: number;
  name: string;
  active: boolean;
  /** Current position in steps. 0 = zeroed. */
  position: number;
  stepsPerRev: number;
  invertDirection: boolean;
  // "Rotary" | "Linear" | "" (empty = unconfigured, raw steps)
  axisType: string;
  gearRatio: number;
  mmPerRev: number;
  // "Generic" | "Gripper" | "Conveyor" | "RotaryTable" — drives the role-specific
  // manual controls and the action-step behavior on the controller.
  role: string;
  /** Distance a role action moves (axis unit when typed, else raw steps). */
  actionDistance: number;
  /** Velocity a role action moves at (axis unit/s — mm/s for a Linear gripper/conveyor). */
  actionVelocity: number;
  /** Gripper (Role === "Gripper"): jaw-gap width (mm) at the two mechanical extremes.
   *  Open/Close drive to these; "grip to X" drives to an absolute gap in between. */
  gripperOpenMm: number;
  gripperClosedMm: number;
  /** Gripper motion: time for a full open / close stroke (s). The per-direction speed is
   *  derived as stroke/time; 0 falls back to actionVelocity. gripperAccel is the ramp (mm/s²). */
  gripperOpenTimeSec: number;
  gripperCloseTimeSec: number;
  gripperAccel: number;
  /** Extra travel (mm) driven past a hard stop on a full Open/Close so the jaws seat firmly
   *  and the tracked position re-references at the clamped limit. 0 = don't over-travel. */
  gripperOverTravelMm: number;
  /** Silo (Role === "Silo", controller docs/aux-silo.md). Optional: older controllers omit them.
   *  Travel = capacity × pitch + clearance; Present lifts the top part level with the rim. */
  siloPitchMm?: number;
  siloCapacity?: number;
  siloClearanceMm?: number;
  siloHomeOverTravelMm?: number;
  /** Homing speed, mm/s. */
  siloHomeSpeed?: number;
  /** Parts currently in the silo (persisted on the controller). */
  siloCount?: number;
  /** Runtime: homed since the last restart / foreign move. */
  siloHomed?: boolean;
};

export type AuxDeviceState = DeviceFirmwareInfo & {
  connected: boolean;
  motorEnabled: boolean;
  deviceId: string;
  deviceName: string;
  portName: string | null;
  axes: AuxAxisChannelState[];
};

/** Steps per physical unit (mm for Linear, deg for Rotary). 0 when not configured. */
export function auxStepsPerUnit(axis: AuxAxisChannelState): number {
  if (!axis.axisType) return 0;
  if (axis.axisType === 'Linear')
    return axis.mmPerRev > 0 ? (axis.stepsPerRev * axis.gearRatio) / axis.mmPerRev : 0;
  return (axis.stepsPerRev * axis.gearRatio) / 360;
}

export function auxUnitLabel(axis: AuxAxisChannelState): string {
  if (axis.axisType === 'Linear') return 'mm';
  if (axis.axisType === 'Rotary') return '°'; // degree sign (escaped so it can't re-mojibake)
  return 'steps';
}

// ── Conveyor tracking (controller docs/conveyor-tracking.md) ──────────────────

/** Where a conveyor's belt travel comes from. */
export type ConveyorSourceKind = "aux" | "timed" | "manual";
/** Part sensor: none, an aux-card latch pin (exact), any IO-device input, or an STB input. */
export type ConveyorSensorKind = "none" | "auxPin" | "io" | "stb";

/** An output reference in the SetOutput step's shape (the belt's run output for a timed source). */
export type ConveyorOutputRef = {
  outputCard: string;          // "stb" | "relay" | "io"
  outputDeviceId?: string | null;
  outputNumber: number;
};

export type ConveyorSource = {
  kind: ConveyorSourceKind;
  /** aux: the aux device and axis driving the belt. */
  deviceId: string | null;
  axis: number | null;
  /** aux: overrides the axis's own steps-per-mm (null = use the axis's Linear settings). */
  mmPerStep: number | null;
  /** timed: the output that runs the belt, and the belt speed while it is on. */
  runOutput: ConveyorOutputRef | null;
  speedMmS: number;
};

export type ConveyorFrame = { x: number; y: number; z: number; rz: number };

export type ConveyorSensor = {
  kind: ConveyorSensorKind;
  /** auxPin / io: the device and its pin. */
  deviceId: string | null;
  pin: number | null;
  /** stb: the STB input number. */
  input: number | null;
  activeHigh: boolean;
  /** X of a part (in the conveyor frame) at the moment the sensor latches it. */
  offsetMm: number;
  /** Re-triggers closer than this along the belt are ignored. */
  minSpacingMm: number;
};

/** A configured conveyor, linked everywhere by its stable `id` (empty = not saved yet). */
export type Conveyor = {
  id: string;
  name: string;
  source: ConveyorSource;
  /** Multiplies counted travel to correct slip / pulley error (set by calibration). */
  scale: number;
  /** In robot base coordinates; +X is the direction of belt travel. */
  frame: ConveyorFrame;
  sensor: ConveyorSensor;
  /** Where along conveyor X the robot may track. Past endMm a part is dropped as missed. */
  window: { startMm: number; endMm: number };
  maxQueue: number;
};

/** One queued part in the status broadcast: its current X in the conveyor frame. */
export type ConveyorPartStatus = { id: string; x: number; travelAtLatch?: number };

/** A conveyor's live state, from the status broadcast's `conveyors` field (≤ 10 Hz). */
export type ConveyorStatus = {
  id: string;
  travelMm: number;
  speedMmS: number;
  running: boolean;
  tracking: boolean;
  trackedPartId: string | null;
  /** Capped at 16 by the controller. */
  parts: ConveyorPartStatus[];
  picked: number;
  missed: number;
  /** Parts latched so far, the belt travel at the last latch, and whether the travel source is
   *  answering (an aux board streaming positions / the run output readable). Newer fields. */
  latched?: number;
  lastLatchTravelMm?: number | null;
  sourceOk?: boolean;
};

/** `ConveyorSample`: the current TCP and belt travel, for calibration. */
export type ConveyorSample = { x: number; y: number; z: number; rz: number; travelMm: number };

/** `ConveyorCalibrate`'s proposal (not saved until the conveyor is saved with it). */
export type ConveyorCalibration = {
  frame: ConveyorFrame;
  scale: number;
  sensorOffsetMm: number | null;
  residualMm: number;
};

// ── USB Cameras ───────────────────────────────────────────────────────────────

export type CameraState = {
  id: string;
  name: string;
  connected: boolean;
  deviceIndex: number;
  width: number;
  height: number;
  targetFps: number;
  enabled: boolean;
  supportedResolutions: { width: number; height: number }[];
  /** Has a saved camera-to-robot calibration (docs/camera-calibration.md). Absent on older controllers. */
  calibrated?: boolean;
  // ── Network cameras (docs/network-cameras.md). All absent on older controllers. ──
  /** Absent = "usb". */
  sourceType?: CameraSourceType;
  /** Stream URL without credentials (network cameras). */
  url?: string;
  username?: string;
  /** Returned so the app can edit it; never render it. */
  password?: string;
  /** RTSP only. Default "tcp". */
  transport?: CameraTransport;
  /** Size the stream actually delivers (0 until connected). */
  streamWidth?: number;
  streamHeight?: number;
  /** Best-effort decode latency estimate, 0 when unknown. */
  latencyMs?: number;
  // ── Sofia / DVRIP (XMeye) cameras (docs/network-cameras.md). `url`/`transport` unused. ──
  /** Sofia only: camera IP / hostname. */
  host?: string;
  /** Sofia only. Default 34567. */
  port?: number;
  /** Sofia only. "Main" (primary, default) or "Extra1" (sub-stream). */
  stream?: CameraStream;
  /** Sofia only: what the camera streams; hints the decoder. Default "h264". */
  codec?: CameraCodec;
  /** Sofia only. "opencv": in-process via a loopback FFmpeg demux (default). "ffmpeg": external process. */
  decoder?: CameraDecoder;
  /** Sofia "ffmpeg" decoder only. Default "ffmpeg". */
  ffmpegPath?: string;
  /** Sofia "ffmpeg" decoder only: "", "auto", "d3d11va", … */
  hwaccel?: string;
};

export type CameraSourceType = "usb" | "network" | "sofia" | "phone";
export type CameraTransport = "tcp" | "udp";

/** One live value a phone/client pushed over `/devices/{id}/ingest`. */
export type DeviceChannel = {
  key: string;
  value: number;
  /** Optional unit label from the phone (informational). */
  unit?: string;
  /** Phone-supplied sample timestamp (Unix ms). */
  unixMs: number;
};

/** A phone/client data device (native, not a plugin). Readable in expressions as `$device.<id>.<channel>`. */
export type DeviceState = {
  id: string;
  name: string;
  enabled: boolean;
  /** True while channel data has arrived recently. */
  connected: boolean;
  /** App-owned provider settings JSON (stored on the controller, pulled by whichever phone provides). */
  providerConfig?: string;
  channels: DeviceChannel[];
};
export type CameraStream = "Main" | "Extra1";
export type CameraCodec = "h264" | "hevc";
export type CameraDecoder = "opencv" | "ffmpeg";

/** Error codes from TestCameraSource for network cameras (docs/network-cameras.md). */
export type CameraSourceTestError = "invalidUrl" | "openFailed" | "noFrame" | "timeout";

/** Error codes from TestCameraSource for Sofia cameras (docs/network-cameras.md). */
export type SofiaSourceTestError =
  "connectFailed" | "loginFailed" | "claimFailed" | "noFrame" | "timeout" | "decoderUnavailable";

export type CameraSourceTestResult = {
  ok: boolean;
  width: number;
  height: number;
  openMs: number;
  firstFrameMs: number;
  /** Sofia only: DVRIP login time, ms. */
  loginMs?: number;
  /** Sofia only: codec identified from the decoded stream. */
  detectedCodec?: "h264" | "hevc" | "unknown";
  /** Sofia only: byte size of the first video frame. */
  firstFrameBytes?: number;
  /** A CameraSourceTestError / SofiaSourceTestError code, or another controller message. */
  error?: string;
};

// ── Camera-to-robot calibration (docs/camera-calibration.md) ─────────────────

export type CalibrationRobotPoint = { x: number; y: number; z: number };

/** A dot found on the calibration sheet. `u, v` are normalized image coordinates (0–1). */
export type CalibrationDot = {
  index: number;
  i: number;
  j: number;
  u: number;
  v: number;
  areaPx: number;
};

/** A dot the robot tip was taught on, as the session reports it. */
export type CalibrationTaughtDot = {
  dotIndex: number;
  i: number;
  j: number;
  robot: CalibrationRobotPoint;
};

/** A taught dot as stored in the saved calibration. */
export type CalibrationStoredDot = {
  i: number;
  j: number;
  u: number;
  v: number;
  robot: CalibrationRobotPoint;
  /** Residual after the rigid fit, when the controller reports it per dot. */
  residualMm?: number;
};

export type Matrix3 = [[number, number, number], [number, number, number], [number, number, number]];

/** Persisted `cameraCalibrations/<cameraId>.json`. */
export type CameraCalibration = {
  cameraId: string;
  imageWidth: number;
  imageHeight: number;
  dotPitchMm: number;
  /** Pixel (px) → sheet mm homography. */
  pixelToSheet: Matrix3;
  /** Sheet mm → robot XY rigid transform. */
  sheetToRobot: { cos: number; sin: number; tx: number; ty: number };
  /** Composed pixel (px) → robot mm homography. */
  pixelToRobot: Matrix3;
  planeZ: number;
  taughtDots: CalibrationStoredDot[];
  gridRows: number;
  gridCols: number;
  dotCount: number;
  gridRmsPx: number;
  taughtRmsMm: number;
  taughtMaxMm: number;
  /** > 1 means the taught distances are longer than the pitch implies. */
  pitchScaleEstimate: number;
  /** The sheet→robot fit needed a reflection (grid axes assigned mirrored). */
  mirrored?: boolean;
  /** Tool that was active while teaching. */
  activeTool: string;
  calibratedUnixMs: number;
};

/** A detection pass: CalibrationStart / CalibrationRedetect. */
export type CalibrationSession = {
  sessionId: string;
  imageWidth: number;
  imageHeight: number;
  dots: CalibrationDot[];
  gridRows: number;
  gridCols: number;
  gridRmsPx: number;
  warnings: string[];
  /** Server-relative path of the annotated JPEG (`/calibration/{sessionId}/image`). */
  imageUrl: string;
  /** Taught dots kept across a re-detect, when the controller reports them. */
  taught?: CalibrationTaughtDot[];
};

export type CalibrationDetectOptions = {
  minDotAreaPx?: number;
  maxDotAreaPx?: number;
  /** Dark dots on white (default true) or white on dark. */
  darkDots?: boolean;
};

/** CalibrationSolve result. */
export type CalibrationSolveResult = {
  calibration: CameraCalibration;
  taughtRmsMm: number;
  taughtMaxMm: number;
  pitchScaleEstimate: number;
  warnings: string[];
};

/** RunVision output coordinate frame. Absent = the controller's default (today's behaviour). */
export type VisionOutputFrame = "pixel" | "normalized" | "robot";

// ── USB Relay ─────────────────────────────────────────────────────────────────

export type UsbRelayState = {
  connected: boolean;
  serial: string | null;
  relays: boolean[] | null;  // index 0 = relay 1, length 4
  names: string[];           // display names, index 0 = relay 1
};

// ── Vision ────────────────────────────────────────────────────────────────────

//
// Vision programs are generic building blocks (image layers + an ordered tool list). The wire
// model and the tool/filter catalogue live in ./visionTools; re-exported here so existing imports
// of the program/result types keep working.

export type {
  VisionProgram, VisionResult, VisionTool, VisionToolType, ImageLayer, VisionFilter, FilterType,
  Region, RegionShape, ToolGrid, ToolLimit, Pose, ToolResult, ToolStatus, ToolCellResult, VPoint,
  VisionToolOutput,
} from "./visionTools";

/** One colour a pixel-count tool matches: RGB with a ± tolerance (0–100, × 2.55 per channel). */
export type ColorEntry = {
  id: string;
  r: number;
  g: number;
  b: number;
  tolerance: number;
};

export function defaultColorEntry(): ColorEntry {
  return { id: `ce_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, r: 128, g: 128, b: 128, tolerance: 20 };
}

// ── Program builder ───────────────────────────────────────────────────────────

export type StepType = 'MoveL' | 'MoveJ' | 'JumpL' | 'JumpJ' | 'SetOutput' | 'Wait' | 'Loop' | 'StatusUpdate' | 'CallRoutine' | 'SetSpeedL' | 'SetSpeedJ' | 'SetVariable' | 'PauseProgram' | 'Label' | 'GoToLabel' | 'IfCondition' | 'SetTool' | 'RunHoming' | 'SetJointPosition' | 'AuxMove' | 'AuxContinuous' | 'AuxStop' | 'AuxEnable' | 'GripperAction' | 'ConveyorAction' | 'RotaryIndex' | 'RunVision' | 'SetLocal' | 'ClearLocal' | 'StartBackground' | 'StopBackground' | 'WaitForBackground' | 'StopwatchControl' | 'SaveImage' | 'ThreadMove' | 'CncProgram' | 'SetBlendRadius' | 'HttpRequest' | 'CaptureImage' | 'HttpReceive' | 'Plugin' | 'Tare' | 'ReadLoadCell' | 'StartRecording' | 'StopRecording' | 'ExportData' | 'Unknown'
  // Program editor v2 (controller docs/program-language.md §4). Order mirrors the controller enum.
  | 'Note' | 'LoopControl' | 'Return' | 'EndProgram' | 'RaiseError' | 'Switch' | 'Try' | 'SavePosition'
  | 'SetSpeedFactor' | 'ListOp' | 'Prompt' | 'MoveC'
  | 'MoveJoints'
  // Conveyor tracking (controller docs/conveyor-tracking.md), appended in the controller's enum order.
  | 'ConveyorTrack' | 'ConveyorEndTracking' | 'ConveyorAddPart' | 'ConveyorClearQueue'
  // Silo role (controller docs/aux-silo.md), appended in the controller's enum order.
  | 'SiloAction'
  // Generic serial device — send a named/raw command to a user-configured serial port.
  | 'SerialCommand'
  // G-code file or inline text (controller docs/gcode.md).
  | 'GcodeProgram';

/**
 * One outbound JSON field. A row is exactly one of three things: a list variable sent as a
 * JSON array, an image variable sent as a base64 string, or an expression evaluated to a
 * number. `listVar` wins over `imageVar`, which wins over `expr` — matching the controller.
 */
export type JsonKeyValue       = { key: string; expr: string; imageVar?: string; listVar?: string };
/** A response key mapped onto a variable. A list variable here is rewritten from a JSON array. */
export type JsonInboundMapping = { key: string; variableName: string };
export type JsonImageMapping   = { key: string; variableName: string };

export const THREAD_PRESETS: { label: string; pitch: number; group: 'metric' | 'imperial' }[] = [
  // Metric coarse
  { label: 'M2x0.4',    pitch: 0.400, group: 'metric' },
  { label: 'M2.5x0.45', pitch: 0.450, group: 'metric' },
  { label: 'M3x0.5',    pitch: 0.500, group: 'metric' },
  { label: 'M3.5x0.6',  pitch: 0.600, group: 'metric' },
  { label: 'M4x0.7',    pitch: 0.700, group: 'metric' },
  { label: 'M5x0.8',    pitch: 0.800, group: 'metric' },
  { label: 'M6x1.0',    pitch: 1.000, group: 'metric' },
  { label: 'M8x1.25',   pitch: 1.250, group: 'metric' },
  { label: 'M10x1.5',   pitch: 1.500, group: 'metric' },
  { label: 'M12x1.75',  pitch: 1.750, group: 'metric' },
  { label: 'M14x2.0',   pitch: 2.000, group: 'metric' },
  { label: 'M16x2.0',   pitch: 2.000, group: 'metric' },
  { label: 'M20x2.5',   pitch: 2.500, group: 'metric' },
  { label: 'M24x3.0',   pitch: 3.000, group: 'metric' },
  // Imperial UNC
  { label: '#4-40',        pitch: 0.635, group: 'imperial' },
  { label: '#6-32',        pitch: 0.794, group: 'imperial' },
  { label: '#8-32',        pitch: 0.794, group: 'imperial' },
  { label: '#10-24',       pitch: 1.058, group: 'imperial' },
  { label: '1/4"-20',      pitch: 1.270, group: 'imperial' },
  { label: '5/16"-18',     pitch: 1.411, group: 'imperial' },
  { label: '3/8"-16',      pitch: 1.588, group: 'imperial' },
  { label: '7/16"-14',     pitch: 1.814, group: 'imperial' },
  { label: '1/2"-13',      pitch: 1.954, group: 'imperial' },
  { label: '5/8"-11',      pitch: 2.309, group: 'imperial' },
  { label: '3/4"-10',      pitch: 2.540, group: 'imperial' },
  { label: '1"-8',         pitch: 3.175, group: 'imperial' },
];

export type Vector6Val = { x: number; y: number; z: number; rx: number; ry: number; rz: number };

export type ConditionOp = '==' | '!=' | '>' | '>=' | '<' | '<=' | 'contains' | 'startsWith' | 'endsWith';

export type ConditionItem = {
  id: string;
  /**
   * A boolean expression — `$enabled`, `$speed > 5`, `$a == $b`. A bare variable is true when
   * non-zero. This is how conditions are authored now; left/operator/right below are the legacy
   * structured form, still read by the controller for older programs.
   */
  expr?: string;
  /**
   * How this item joins the one BEFORE it. Unset falls back to the group's `combinator`.
   * AND binds tighter than OR: `A and B or C` reads as `(A and B) or C` — the controller
   * evaluates the group as an OR of AND-runs.
   */
  join?: 'AND' | 'OR';
  left?: string;
  operator?: ConditionOp;
  right?: string;
};

export type ConditionGroup = {
  combinator: 'ALL' | 'ANY';
  items: ConditionItem[];
};

export type ElseIfBranch = {
  id: string;
  condition: ConditionGroup;
  steps: ProgramStep[];
};

/**
 * One case of a Switch step: runs when the switch value equals any of `values` (each an
 * expression, compared with == within 1e-9). First match wins; no fall-through.
 */
export type SwitchCase = {
  id: string;
  values: string[];
  steps: ProgramStep[];
};

/** A routine out / in-out parameter (`key`) copied into a caller variable when the routine returns. */
export type RoutineOutputMapping = { key: string; variableName: string };

/** Note step style: a free note, or a section header that can collapse the steps up to the next one. */
export type NoteStyle = 'note' | 'section';
export type LoopControlAction = 'break' | 'continue';
export type WaitTimeoutAction = 'continue' | 'error';
export type OutputAction = 'set' | 'toggle';
export type SavePositionTo = 'variable' | 'point';
export type SavePositionMode = 'replace' | 'append' | 'insert' | 'set';
/** 'joints' stores the joint values {j1, j2, j3, j4} into an Objects (Record) list. */
export type SavePositionSource = 'actual' | 'target' | 'joints';

/** A move's speed profile; the robot config's `motionProfile` when a step leaves it unset. */
export type MotionProfile = 'trapezoid' | 'scurve';
export type ListAction =
  | 'append' | 'insert' | 'removeAt' | 'clear' | 'set' | 'setField' | 'sort' | 'reverse' | 'copyFrom';
export type PromptInput = 'none' | 'number' | 'text';
/** A routine variable's parameter role. Absent = not a parameter. */
export type ParamMode = 'in' | 'out' | 'inOut';
/** A program's preferred editor view (app-owned). */
export type EditorMode = 'blocks' | 'text';

/**
 * One record in an object-list variable: named numeric fields. Numbers only — booleans are
 * 0/1 — because expressions evaluate to numbers, so a string field would have nothing to
 * evaluate to.
 */
export type ObjectRecord = Record<string, number>;

/**
 * What one element of a list variable is shaped like.
 *
 * All of them are stored as ObjectRecord — a Number or Boolean under the reserved `value`
 * key, a Point under x/y/z/rx/ry/rz — because a record is already a bag of named numbers
 * and the rest are special cases of it. The element type is still needed because the
 * *syntax* and the rendering differ: only Number and Boolean lists answer a bare `$v[0]`,
 * only a Point list has a defined axis order for positional `$v[0][2]`, and only a Boolean
 * list reads back as True/False rather than 1/0.
 *
 * Mirrors ListElementType in the controller's Models.cs, and goes over the wire as this
 * string. Neither side is covered by the golden-JSON drift guard, which is program steps
 * only, so the two definitions have to be kept in step by hand.
 */
export type ListElementType = 'Number' | 'Boolean' | 'Point' | 'Record';

/** The key a Number- or Boolean-element list stores its scalar under. Mirrors ObjectRecord.ScalarKey. */
export const LIST_SCALAR_KEY = 'value';

/** Axis order for positional access on a Point list — `$pts[0][2]` is z. */
export const POINT_AXES = ['x', 'y', 'z', 'rx', 'ry', 'rz'] as const;

/**
 * Element types whose element *is* the value, so `$v[0]` resolves without an accessor
 * and the variable editor can offer a row per element. Mirrors ListVar.HasScalarElements.
 */
export const hasScalarElements = (t: ListElementType): boolean =>
  t === 'Number' || t === 'Boolean';

export const numberItem = (v: number): ObjectRecord => ({ [LIST_SCALAR_KEY]: v });

/** A boolean element is stored as the 0/1 a record can hold, same as the controller. */
export const booleanItem = (v: boolean): ObjectRecord => ({ [LIST_SCALAR_KEY]: v ? 1 : 0 });

export const pointItem = (p: Vector6Val): ObjectRecord => ({
  x: p.x, y: p.y, z: p.z, rx: p.rx, ry: p.ry, rz: p.rz,
});

export const itemScalar = (r: ObjectRecord): number => r[LIST_SCALAR_KEY] ?? 0;

export const itemBool = (r: ObjectRecord): boolean => itemScalar(r) !== 0;

export const itemPoint = (r: ObjectRecord): Vector6Val => ({
  x: r.x ?? 0, y: r.y ?? 0, z: r.z ?? 0, rx: r.rx ?? 0, ry: r.ry ?? 0, rz: r.rz ?? 0,
});

export type ProgramVariable = {
  id: string;
  name: string;
  value: number;
  /**
   * An expression evaluated at program start to produce the initial value, used instead
   * of `value` when set. Number and Boolean scalars only — a boolean takes the usual
   * non-zero-is-true reading, so `$count > 5` works.
   *
   * `value` is still written alongside it, holding the last result the editor could
   * compute, so a controller that does not understand this field — or an expression that
   * fails at runtime — falls back to a sensible number rather than 0.
   */
  valueExpression?: string;
  /**
   * When set, this is a list variable. Every element is a record of named numbers: a
   * Number or Boolean element keeps its scalar under `value` (a boolean as 0/1), a Point
   * element under x/y/z/rx/ry/rz. `elementType` says which. Read it through
   * `variableList()` rather than directly, so the legacy fields below are folded in too.
   */
  items?: ObjectRecord[];
  /** Shape of each element in `items`. Absent reads as 'Record'. */
  elementType?: ListElementType;
  /** One point (x, y, z, rx, ry, rz) rather than a list: `items` holds just it, elementType is 'Point'.
   *  Read as `$p.x`; `$p` alone is a move target. */
  isPoint?: boolean;

  // ── Legacy list fields ──────────────────────────────────────────────────────
  // Read-only. Kept so programs saved before the list types were unified still load;
  // nothing writes them any more, and a program re-saved by a current build carries
  // `items` instead.

  /** @deprecated Superseded by `items` with elementType 'Number'. */
  values?: number[];
  /** @deprecated Superseded by `items` with elementType 'Point'. */
  points?: Vector6Val[];
  /** @deprecated Superseded by `items` with elementType 'Record'. */
  objects?: ObjectRecord[];

  description?: string;
  /** When true, this variable is displayed as True/False (stored as 1/0). */
  isBoolean?: boolean;
  /** When true, this scalar variable is shared across all concurrently running programs (global variable store). */
  isGlobal?: boolean;
  /** When true, the current runtime value is shown on the monitor page while the program runs. */
  displayOnMonitor?: boolean;
  /**
   * When true, a program display page may seed this variable's value at launch — startProgram
   * carries a `variables` map that overrides the declared initial value before the run. Only
   * scalars/booleans/strings are seedable (not lists, images or computed variables).
   */
  isInput?: boolean;
  /** When true, this variable is a stopwatch — its value holds elapsed milliseconds, updated every tick at runtime. */
  isStopwatch?: boolean;
  /** When true, the runtime value is saved to disk when the program finishes and restored on the next run. */
  isPersistent?: boolean;
  /** When true, this variable holds a string value (stored in stringValue). */
  isString?: boolean;
  /** String variable initial/default value — only meaningful when isString is true. */
  stringValue?: string;
  /**
   * When true, this variable stores encoded image bytes as a base64 string. CaptureImage
   * writes a camera JPEG; an HttpRequest inbound mapping writes whatever the server sent,
   * which is often a PNG. Use `imageDataUri` rather than assuming a format.
   */
  isImage?: boolean;
  /**
   * When true, this is a computed variable (a user-defined property): `valueExpression`
   * is a formula re-evaluated every time the variable is read, against the live
   * variables, IO and properties. It has no stored value and cannot be assigned.
   * Only `isBoolean`, `isGlobal` and `displayOnMonitor` combine with it; `value`,
   * `items`, `isPersistent`, `isString`, `isImage` and `isStopwatch` do not.
   * See docs/expressions-and-variables.md section 7 in the controller.
   */
  isComputed?: boolean;
  /**
   * On a routine's variables: makes it a parameter. `in` is set from the caller's argument
   * before the routine runs, `out` is copied to the caller's mapped variable when it returns,
   * `inOut` both. Parameters share the caller's scope, so name them distinctly.
   */
  paramMode?: ParamMode;
};

/** True for a computed variable — readable in expressions, never a write target. */
export const isComputedVariable = (v: ProgramVariable): boolean => v.isComputed === true;

/** Can be a write target (Set Variable, loop index/value, vision/HTTP outputs). */
export const isAssignableVariable = (v: ProgramVariable): boolean => !isComputedVariable(v);

/**
 * A variable's list elements, folding in the legacy `values` / `points` / `objects` fields
 * so programs saved before the list types were unified still read. Returns null when the
 * variable is not a list at all.
 *
 * `items` is consulted first, so a program carrying both — written by a current build,
 * then edited by an older one — resolves to the current field rather than silently
 * reverting. Mirrors ProgramVariable.ToListVar() in the controller.
 */
export function variableList(
  v: ProgramVariable,
): { elementType: ListElementType; items: ObjectRecord[] } | null {
  if (v.isPoint) return { elementType: 'Point', items: [v.items?.[0] ?? pointItem({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 })] };
  if (v.items)  return { elementType: v.elementType ?? 'Record', items: v.items };
  if (v.points) return { elementType: 'Point',  items: v.points.map(pointItem) };
  if (v.objects) return { elementType: 'Record', items: v.objects };
  // An empty legacy number list was indistinguishable from a scalar and was treated as
  // one. Preserved deliberately: changing it would turn some saved scalars into lists.
  if (v.values && v.values.length > 0)
    return { elementType: 'Number', items: v.values.map(numberItem) };
  return null;
}

/** One point, not a list. (`isPointListVariable` is true for it too: it goes wherever `$pts[i]` does.) */
export const isPointVariable = (v: ProgramVariable): boolean => v.isPoint === true;

/** "x 100, y 20, z 50, rz 90" — a point variable's starting value; axes at 0 past z are left out. */
export function pointText(v: ProgramVariable): string {
  const p = itemPoint(variableList(v)?.items[0] ?? {});
  return POINT_AXES.filter(a => a === 'x' || a === 'y' || a === 'z' || p[a] !== 0)
    .map(a => `${a} ${Math.round(p[a] * 1000) / 1000}`).join(', ');
}

export type PointAxis = typeof POINT_AXES[number];

/** True when the variable holds elements: a list of any type, or a single point. */
export const isListVariable = (v: ProgramVariable): boolean => variableList(v) !== null;

/** A list of poses — the only kind usable as a move target or a RunVision points output. */
export const isPointListVariable = (v: ProgramVariable): boolean =>
  variableList(v)?.elementType === 'Point';

/** A list of open-ended records — what a gridded vision zone fills. */
export const isRecordListVariable = (v: ProgramVariable): boolean =>
  variableList(v)?.elementType === 'Record';

/**
 * A list whose elements are values rather than structures — Number or Boolean. These are
 * the ones authored by hand and the only ones a forEach can hand to a value variable.
 */
export const isScalarListVariable = (v: ProgramVariable): boolean => {
  const list = variableList(v);
  return list != null && hasScalarElements(list.elementType);
};

export type ProgramVariableSnapshot = {
  name: string;
  value: number;
  isBoolean: boolean;
};

/**
 * One display image variable, as reported alongside the variable snapshot.
 *
 * The bytes are not here — the controller sends name and revision only, and the image is
 * fetched with getProgramVariableImage when the revision changes. The variable poll runs
 * several times a second and a base64 camera frame is a few hundred kilobytes, so
 * inlining one would mean re-sending a picture that had not changed, over and over.
 *
 * Revision 0 means the variable is declared but nothing has been written to it yet.
 * Compare revisions for inequality rather than for increase: a program restarted in a
 * fresh executor begins counting again, so the number can legitimately go down.
 */
export type ProgramImageSnapshot = {
  name: string;
  revision: number;
};

/**
 * A base64 image as a data URI, with the mime read off the first bytes.
 *
 * Image variables do not record their format — CaptureImage puts a camera JPEG in one and
 * an HttpRequest inbound mapping puts whatever the server sent, so the same variable can
 * hold either. Base64 encodes three bytes to four characters from the start, which makes
 * the leading characters a stable signature: a PNG always begins `iVBORw0K` and a JPEG
 * always begins `/9j/`.
 *
 * Returns null for empty input, so a caller can tell "nothing written yet" from an image.
 */
export function imageDataUri(base64: string | undefined | null): string | null {
  if (!base64) return null;
  const mime = base64.startsWith('iVBORw0K') ? 'image/png'
             : base64.startsWith('R0lGOD')   ? 'image/gif'
             : base64.startsWith('UklGR')    ? 'image/webp'
             // JPEG last as the default: it is what CaptureImage writes, and it is what
             // every call site assumed before there was anything else to hold.
             : 'image/jpeg';
  return `data:${mime};base64,${base64}`;
}

export type ProgramStep = {
  id: string;
  type: StepType;
  name?: string;
  /** Free text shown under the step in the editor. Never executed. A Note step's text. */
  comment?: string;
  /**
   * `false` skips the step — and a block's whole body — at run time (it still counts as a
   * step). Absent means enabled. Read through `isStepEnabled()`.
   */
  enabled?: boolean;
  pointName?: string;
  /**
   * Stable id of the referenced saved point (preferred over pointName). Lets a move
   * step keep its link when the point is renamed; pointName is kept as a display
   * cache and a fallback for controllers/programs saved before ids existed.
   */
  pointId?: string;
  speed?: number;
  accel?: number;
  decel?: number;
  // Move blending — when blend is on the move rounds its corner into the next move
  // instead of stopping. blendRadius optionally overrides the program's current default
  // blend radius (set by a SetBlendRadius step). Also holds the value for SetBlendRadius.
  blend?: boolean;
  blendRadius?: number;
  // Position offset added directly to the target point (mm / deg)
  offsetX?: number;
  offsetY?: number;
  offsetZ?: number;
  offsetRX?: number;
  offsetRY?: number;
  offsetRZ?: number;
  // Local tool offset applied at execution time (mm / deg)
  toolOffsetX?: number;
  toolOffsetY?: number;
  toolOffsetZ?: number;
  toolOffsetRX?: number;
  toolOffsetRY?: number;
  toolOffsetRZ?: number;
  // Per-axis absolute overrides — replace the calculated axis value (base + offset) (mm / deg)
  overrideX?: number;
  overrideY?: number;
  overrideZ?: number;
  overrideRX?: number;
  overrideRY?: number;
  overrideRZ?: number;
  outputNumber?: number;
  outputValue?: boolean;
  outputCard?: string;     // "stb" | "relay" | "io"
  outputDeviceId?: string;   // only for nano
  pulseMs?: number;        // >0 = pulse; set to outputValue for pulseMs then flip
  pulseBlocking?: boolean; // when true, block program execution until pulse completes
  // Load cell (Tare, ReadLoadCell)
  loadCellDeviceId?: string;
  loadCellPin?: number;
  loadCellUnit?: string;   // ReadLoadCell: unit to store (default grams)
  // Serial command (SerialCommand) — send a named or raw command to a generic serial device.
  serialDeviceId?: string;       // DeviceRef (stable id)
  serialDeviceName?: string;     // display cache
  serialCommandId?: string;      // named command id (when using a saved command)
  serialText?: string;           // raw payload (when not using a named command); supports {{expr}}
  serialExpectReply?: boolean;   // wait for a reply line
  serialResultVariable?: string; // variable to store the reply line into (when expectReply)
  serialTimeoutMs?: number;      // reply wait timeout (default 1000)
  // Stop / record on condition — optional on move steps (MoveL, MoveJ, JumpL, JumpJ, AuxMove,
  // GripperAction). The condition is evaluated every executor tick while the move is in flight;
  // null/empty = feature off. A force limit is just `$io.<nano>.<loadcell> >= <grams>` (load cells
  // read in grams; see ioPinSymbol()).
  moveStopCondition?: ConditionGroup;
  /**
   * `stop` (default): the move ends where it is the first time the condition is true and the
   * program continues with the next step. `record`: the move runs to its target; only the
   * position at the first true evaluation is captured.
   */
  moveStopMode?: 'stop' | 'record';
  /**
   * Where to write the position at the moment the condition first became true. Robot moves: a
   * Points list variable, replaced with exactly one element (the live robot position, so
   * `$var[0]` reads it). Aux moves: a numeric variable receiving the axis position in its
   * physical unit, or raw steps when the axis has no unit.
   */
  moveStopPositionVariableName?: string;
  /** Numeric/boolean variable set when the move completes: 1 if the condition fired, 0 if not. */
  moveStopFlagVariableName?: string;
  waitMs?: number;
  loopCount?: number;
  loopSteps?: ProgramStep[];
  statusMessage?: string;
  statusWarning?: string;
  statusError?: string;
  statusSeverity?: 'Info' | 'Warning' | 'Error';
  routineName?: string;
  routineId?: string;
  // SetVariable
  variableName?: string;
  variableExpr?: string;
  // Variable expressions — keyed by camelCase field name, override literal numeric values at execution time
  expressions?: Record<string, string>;
  gridPoint?: GridPoint;
  stackPoint?: StackPoint;
  // Label / GoToLabel
  labelId?: string;
  labelName?: string;
  // IfCondition
  condition?: ConditionGroup;
  ifSteps?: ProgramStep[];
  elseIfBranches?: ElseIfBranch[];
  elseSteps?: ProgramStep[];
  // SetTool — toolId is the stable link (rename-proof); toolName is a display label / fallback.
  toolName?: string;
  toolId?: string;
  // SetJointPosition — manually home one joint by declaring its value (no motion).
  // jointIndex: 0=J1/X, 1=Horizontal/Y, 2=Vertical/Z, 3=J4/RZ. jointValue is the literal;
  // an expressions.jointValue entry overrides it at runtime (e.g. an external reading).
  jointIndex?: number;
  jointValue?: number;
  // SetLocal / ClearLocal — also used as per-step local override on move steps.
  // localId is the stable link (rename-proof); localName is a display label / fallback.
  localName?: string;
  localId?: string;
  // JumpL / JumpJ
  jumpZ?: number;
  jumpZStart?: number;
  jumpZEnd?: number;
  // RunVision
  visionProgramId?: string;
  visionProgramName?: string;
  /** Coordinate frame point outputs are written in ("robot" needs a calibrated camera). */
  outputFrame?: VisionOutputFrame;
  /** Optional: the program's overall pass (0/1) is written here. */
  passVariable?: string;
  /** Tool values written to variables — any values key, or passed / cells / items / points / pose. */
  toolOutputs?: VisionToolOutput[];
  /**
   * Superseded by pointNameExpr, which expresses the same thing as "$name[index]".
   * Still read so programs saved before the merge keep running; the builder rewrites
   * them to pointNameExpr on save and no longer writes these.
   */
  varPointName?: string;
  varPointIndex?: string;
  /**
   * Variable point target for move steps (overrides pointName when set). Resolved two
   * ways: an expression that is only an indexed points variable ("$pts[$i]") yields
   * those coordinates directly, anything else is interpolated to text naming a saved
   * point ("$target", "{$binPrefix}{$index}"). Either way it is re-resolved on every
   * execution, so assigning the variables it references retargets the move.
   */
  pointNameExpr?: string;
  // StartBackground / StopBackground / WaitForBackground
  backgroundProgramName?: string;
  backgroundProgramId?: string;
  // StopwatchControl
  stopwatchAction?: 'Start' | 'Stop' | 'Reset';
  stopwatchVariableName?: string;
  // SaveImage
  saveImagePath?: string;
  saveImageCameraId?: string;
  // Wait condition mode
  waitMode?: 'duration' | 'condition';
  waitCondition?: ConditionGroup;
  waitTimeoutMs?: number;
  waitTimeoutVariableName?: string;
  // Loop forEach / while mode
  loopMode?: 'count' | 'forEach' | 'while';
  forEachVariableName?: string;
  forEachValueVariableName?: string;
  forEachIndexVariableName?: string;
  loopWhileCondition?: ConditionGroup;
  // AuxMove / AuxContinuous / AuxStop
  auxDeviceId?: string;
  auxAxisIndex?: number;
  auxSteps?: number;        // signed — negative = reverse direction (raw steps)
  auxDistance?: number;     // physical distance: mm (Linear) or degrees (Rotary)
  auxUnit?: string;         // "mm" | "deg" — when set, auxDistance + physical velocity used
  auxVelocity?: number;     // steps/sec OR physical unit/sec when auxUnit set
  auxAccel?: number;        // steps/sec² OR physical unit/sec² when auxUnit set
  auxDecel?: number;        // steps/sec² (AuxMove + AuxStop ramp-down)
  auxWaitForDone?: boolean; // AuxMove: block until complete (default true)
  auxImmediate?: boolean;   // AuxStop: hard stop when true
  auxAbsolute?: boolean;    // AuxMove: true = move to absolute position, false/undefined = relative offset
  auxEnable?: boolean;      // AuxEnable: true = enable motors, false = disable
  // Role action steps. Conveyor/rotary use the axis's configured actionDistance/actionVelocity.
  // Gripper derives speed from the open/close time but may override via auxVelocity (mm/s) and
  // auxAccel (mm/s²); GripTo also uses gripTargetMm.
  gripperAction?: string;   // GripperAction: "Open" | "Close" | "GripTo"
  gripTargetMm?: number;    // GripperAction "GripTo": absolute jaw-gap target (mm)
  conveyorAction?: string;  // ConveyorAction: "RunForward" | "RunReverse" | "Stop"
  rotaryDirection?: number; // RotaryIndex: 1 | -1
  rotaryCount?: number;     // RotaryIndex: number of indexes
  siloAction?: string;      // SiloAction: "Home" | "Present" | "Accept" | "Refill" | "SetCount"
  siloCount?: number;       // SiloAction "SetCount": parts now in the silo (expression-capable)
  // Conveyor tracking (controller docs/conveyor-tracking.md) — linked by the conveyor's stable id.
  conveyorId?: string;      // ConveyorTrack/AddPart/ClearQueue; ConveyorEndTracking: optional (default = the tracked one)
  trackWait?: boolean;      // ConveyorTrack: wait for a part to enter the window (default true)
  trackTimeoutMs?: number;  // ConveyorTrack: give up waiting after this long (→ conveyorTimeout); unset = forever
  partOffsetMm?: number;    // ConveyorAddPart: X of the part in the conveyor frame now (expressions.partOffsetMm overrides)
  conveyorRelease?: boolean; // ConveyorEndTracking: count the part as released instead of picked
  // ThreadMove
  threadDistance?: number;
  threadPitch?: number;
  threadPeck?: boolean;
  threadPeckDepth?: number;
  threadPeckRetract?: number; // retract per peck; omitted = full retract to start each peck
  threadExitHeight?: number;  // finish this far past the start on the way out (exit higher)
  threadReverseOut?: boolean;
  // CncProgram — cncSpec is the current format (steps generated at runtime by
  // the controller); cncProgramSteps holds baked steps from older versions.
  cncDxfFile?: string;
  cncSafeZ?: number;
  cncProgramSteps?: ProgramStep[];
  cncSpec?: CncSpec;
  // GcodeProgram — gcodeFile names a stored file (uploaded via /gcode); gcodeText is inline.
  gcodeFile?: string;
  gcodeText?: string;
  /** Where the file's X0 Y0 Z0 is. Default "active": the active local, else the robot's zero.
   *  "local" uses localId / localName. */
  gcodeZero?: "active" | "robot" | "local" | "current";
  /** What the file's A drives. Default: the robot's setting. "joint4" is joint 4 as an axis of its
   *  own; "aux" uses auxDeviceId / auxAxisIndex. */
  gcodeAxis?: "default" | "tool" | "joint4" | "aux";
  // HttpRequest
  jsonUrl?: string;
  jsonWaitForResponse?: boolean;
  jsonTimeoutMs?: number;
  jsonOutbound?: JsonKeyValue[];
  jsonInbound?: JsonInboundMapping[];
  jsonImageOutbound?: JsonImageMapping[];
  // StartRecording — adds recordValueExpr to this list every recordIntervalMs (default 100), or captures a load
  // cell (loadCellDeviceId/loadCellPin) into it, filled on StopRecording. StopRecording — which one (none = all).
  recordVariableName?: string;
  recordValueExpr?: string;
  recordIntervalMs?: number;
  // ExportData — write variable(s) to a file; exportColumns reuses the HttpRequest outbound row shape
  exportFormat?: string;   // "csv" | "json"
  exportPath?: string;     // $variable / $time_ms template
  exportColumns?: JsonKeyValue[];
  // CaptureImage
  captureImageVariableName?: string;
  captureImageCameraId?: string;
  // HttpReceive
  httpReceiveName?: string;
  httpReceiveTimeoutMs?: number;
  httpReceiveInbound?: JsonInboundMapping[];
  // Plugin (docs/plugins.md §6) — a step contributed by an installed plugin.
  /** Manifest `id` of the plugin that provides the step. */
  pluginId?: string;
  /** The plugin manifest's `steps[].id`. */
  pluginStepId?: string;
  /**
   * One entry per declared param, every value TEXT interpreted by the param's type
   * (number/boolean → expression, string → template, enum → option, point → point ref,
   * list/image/variable → variable name). An absent key means the manifest default.
   */
  pluginParams?: Record<string, string>;
  /** Which outputs to write and into which variable. Unmapped outputs are not written. */
  pluginOutputs?: PluginStepOutput[];
  /** Overrides the manifest step timeout (0 = none). Absent = manifest default. */
  pluginTimeoutMs?: number;
  // Unknown — preserved original type name for display and recovery
  unknownStepType?: string;

  // ── Program editor v2 (controller docs/program-language.md §4.1–4.3) ────────
  // Note — text in `comment`.
  noteStyle?: NoteStyle;
  // LoopControl — leave the loop, or skip to its next iteration. Default "break".
  loopControl?: LoopControlAction;
  // RaiseError — message template (required) and an identifier code (default "userError").
  // EndProgram uses `statusMessage` for its optional message.
  errorMessage?: string;
  errorCode?: string;
  // Switch — `switchExpr` evaluated once; first equal case runs, else `switchDefault`.
  switchExpr?: string;
  switchCases?: SwitchCase[];
  switchDefault?: ProgramStep[];
  // Try — retry `trySteps` `tryRetries` times (`tryRetryDelayMs` apart), then run `catchSteps`.
  // `catchCodes` empty = every catchable code. The error variables are text variables.
  trySteps?: ProgramStep[];
  catchSteps?: ProgramStep[];
  tryRetries?: number;
  tryRetryDelayMs?: number;
  catchCodes?: string[];
  errorVariableName?: string;
  errorCodeVariableName?: string;
  // Wait — what a condition wait does on timeout (default "continue").
  waitTimeoutAction?: WaitTimeoutAction;
  // CallRoutine parameters — param → expression (template for a text param); outputs back.
  routineArgs?: Record<string, string>;
  routineOutputs?: RoutineOutputMapping[];
  // SetOutput — "toggle" flips the output; "set" (default) uses outputValue or expressions.outputValue.
  outputAction?: OutputAction;
  // SavePosition — into a Points list (`variableName`) or a saved point (`pointId`/`pointName`).
  // `savePositionIndex` may be an expression under expressions.savePositionIndex.
  savePositionTo?: SavePositionTo;
  savePositionMode?: SavePositionMode;
  savePositionIndex?: number;
  savePositionSource?: SavePositionSource;
  // SetSpeedFactor — percent 1–100 (expression key speedFactor).
  speedFactor?: number;
  // MoveC — the via point; the end target uses the normal target fields. arcTolerance in mm.
  viaPointId?: string;
  viaPointName?: string;
  viaPointNameExpr?: string;
  arcTolerance?: number;
  // MoveJoints (MoveAbsJ) — a joint target: `jointsExpr` gives a joints value ($home[0] — an Objects
  // list element with j1…j4 — or jointsOf(…)); j1…j4 (or expressions.j1…j4) set joints on top of it.
  // An empty joint keeps its current value. ASTRO: J1 °, J2 radial mm, J3 vertical mm, J4 °; CNC: X Y Z RZ.
  jointsExpr?: string;
  j1?: number;
  j2?: number;
  j3?: number;
  j4?: number;
  // MoveL / MoveJ / MoveJoints / JumpL / JumpJ — this move's speed profile (unset = the robot config's).
  motionProfile?: MotionProfile;
  // ListOp — mutates the list in `variableName`. listIndex may be an expression (expressions.listIndex).
  listAction?: ListAction;
  listIndex?: number;
  listValueExpr?: string;
  listFields?: Record<string, string>;
  listSourceVariable?: string;
  listSortField?: string;
  listSortDescending?: boolean;
  // Prompt — an operator dialog published in the program status, answered with AnswerPrompt.
  promptTitle?: string;
  promptMessage?: string;
  promptButtons?: string[];
  promptInput?: PromptInput;
  promptDefault?: string;
  promptMin?: number;
  promptMax?: number;
  /** A number variable receives the button index (from 0); a text variable its label. */
  promptResultVariableName?: string;
  promptInputVariableName?: string;
  /** 0 / absent = wait forever. */
  promptTimeoutMs?: number;
  /** Button index chosen on timeout; absent = fail with promptTimeout. */
  promptTimeoutButton?: number;
};

/** True unless the step is explicitly disabled (`enabled: false`). */
export const isStepEnabled = (s: ProgramStep): boolean => s.enabled !== false;

/** One output mapping of a Plugin step: manifest output `key` → program variable. */
export type PluginStepOutput = { key: string; variableName: string };

/** Hole position for CNC threading (robot coordinates, mm). */
export type CncHole = { x: number; y: number };

/**
 * CNC toolpath specification saved on a CncProgram step. Holes are threaded
 * and contours followed from the same block; the controller expands this into
 * steps at runtime so large toolpaths don't bloat the stored program. The
 * selection indexes and placement settings restore the CNC builder UI.
 */
export type CncSpec = {
  file?: string;
  safeZ: number;
  // Holes — drilled or threaded, per holeOp
  holes?: CncHole[];
  holeIndexes?: number[];
  /** "thread" (default) taps each hole with the pitch below; "drill" plunges straight down. */
  holeOp?: "drill" | "thread";
  holeDepth?: number;
  threadPitch?: number;
  holePeck?: boolean;
  holePeckDepth?: number;
  threadReverseOut?: boolean;
  // Contours — baked robot-space polylines ([x0,y0,x1,y1,…] per contour)
  paths?: number[][];
  contourIndexes?: number[];
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  flipY?: boolean;
  activeZ?: number;
  activeSpeed?: number;
  activeAccel?: number;
  activeDecel?: number;
  /** Dynamics for safe-Z travel between contours and the retract; plunge uses active dynamics. */
  travelSpeed?: number;
  travelAccel?: number;
  travelDecel?: number;
  blendRadius?: number;
  detail?: number;
  /** Max endpoint gap (mm) for chaining touching segments into one pass. */
  joinTolerance?: number;
  /** Tool-radius compensation applied when the paths were baked (app-side). */
  offsetMode?: "none" | "outside" | "inside";
  offsetDistance?: number;
  /**
   * "absolute" (default): baked coordinates used as-is. "current": the robot's
   * position when the block starts becomes the origin — all X/Y/Z relative.
   */
  originMode?: "absolute" | "current";
  /** Base-contour indexes run in reverse direction (baked into paths). */
  contourReversed?: number[];
  /** Preferred start point per base-contour index (closed loops; baked into paths). */
  contourStarts?: Record<string, CncHole>;
  /**
   * $variable expressions for motion fields, keyed by spec field name (safeZ,
   * activeZ, activeSpeed, activeAccel, activeDecel, travelSpeed, travelAccel,
   * travelDecel, blendRadius, threadDepth, threadPitch). Evaluated on the
   * robot at run time.
   */
  expressions?: Record<string, string>;
};

// ── Custom display pages ─────────────────────────────────────────────────────

/** The kinds of widget the visual display-page builder can place. */
export type DisplayWidgetType =
  | "value"    // a variable's live value
  | "gauge"    // a variable on a dial with min/max
  | "boolean"  // a true/false lamp
  | "graph"    // a live line chart (load cell, or a variable sampled over time)
  | "image"    // a display-image variable
  | "camera"   // a live camera stream (the controller's /camera/{id}/ws feed), like the IO page
  | "button"   // run / stop / seed-inputs action
  | "text"     // static heading / caption
  | "plugin"   // an embedded live plugin UI
  | "status"   // the program's run state (status + current step)
  | "cell3d";  // the live 3D view of the robot and its cell

/**
 * One widget on a display page. `x`/`y`/`w`/`h` are in grid cells (columns × auto rows); the
 * compiler (displayCompiler) turns it into positioned bridge HTML. `config` is type-specific —
 * see DISPLAY_WIDGET_DEFS for each type's fields.
 */
export type DisplayWidget = {
  id: string;
  type: DisplayWidgetType;
  x: number;
  y: number;
  w: number;
  h: number;
  config: Record<string, any>;
};

/** A visual display-page layout: a grid of configured widgets. */
export type DisplayPageLayout = {
  /** Number of grid columns (cells across). */
  cols: number;
  /** Pixel height of one grid row. */
  rowHeight: number;
  widgets: DisplayWidget[];
  /** Page colours: "light" (the default, like the app), "dark", or "auto" (follows the device). */
  theme?: "dark" | "light" | "auto";
};

/** Which editor authored the page — widgets compile to HTML; html is raw/uploaded. */
export type DisplayPageMode = "widgets" | "html";

export type BuiltProgram = {
  id?: string;
  name: string;
  description: string;
  steps: ProgramStep[];
  variables?: ProgramVariable[];
  /**
   * Points that belong to THIS program, taught from the Program page and bundled with it (they
   * travel with the program). They coexist with the global point library; a move step's
   * pointId/pointName resolves against these first, then the global library. Absent/empty = none.
   */
  points?: Point[];
  /**
   * Custom display page — a dashboard that shows this program's variables/state/images/graphs
   * and offers inputs + a run button, rendered in a sandboxed WebView via the host bridge.
   * `displayPageMode` picks what renders: "widgets" compiles `displayPageLayout`, "html" (or
   * absent, for older pages) renders `displayPageHtml` directly.
   */
  displayPageHtml?: string;
  displayPageMode?: DisplayPageMode;
  displayPageLayout?: DisplayPageLayout;
  lastUpdatedUnixMs: number;
  isRoutine?: boolean;
  isBackground?: boolean;
  /** When true, all running background programs are stopped when this program finishes. */
  killBackgroundOnStop?: boolean;
  /** The program's preferred editor view, remembered per program. Absent = the app default. */
  /** The view it opens in; "gcode" = made in the G-code editor (see services/gcodeProgram). */
  editorMode?: EditorMode | "gcode";
};

// ── Program-editor services (docs/expressions-and-variables.md) ──────────────

export type ValidationSeverity = "error" | "warning";

/** Codes the controller documents today. Others may appear later, so `code` stays a string. */
export type KnownValidationCode =
  | "unknownPoint" | "unknownTool" | "unknownLocal" | "unknownRoutine" | "unknownVisionProgram"
  | "unknownGrid" | "unknownStack" | "unknownLabel" | "duplicateLabel" | "unknownVariable"
  | "unknownProperty" | "expressionSyntax" | "emptyLoop" | "emptyBranch" | "missingField"
  | "routineRecursion" | "disabledStep" | "unreachableStep" | "unusedVariable"
  | "computedCycle" | "computedVariable" | "computedGlobalScope" | "computedKindConflict"
  | "untaughtGrid"
  // Plugins (docs/plugins.md §6)
  | "unknownPlugin" | "unknownPluginStep" | "pluginNotRunning" | "pluginParamMissing"
  | "pluginParamEnum" | "pluginOutputType" | "unknownPluginFunction"
  // Program editor v2 (docs/program-language.md §4.2–4.3)
  | "loopControlOutsideLoop" | "unknownParam" | "paramMissing" | "paramOutputType"
  | "duplicateCaseValue" | "unsupportedOnStep" | "pointWriteInBackground";

/** One problem reported by `ValidateBuiltProgram`. */
export type ValidationProblem = {
  /** The step the problem is on. Empty for program-level problems (e.g. unusedVariable). */
  stepId: string;
  /** Human-readable location of the step in the tree, as the controller renders it. */
  stepPath: string;
  /** The step field at fault, when the problem is about one field. */
  field?: string;
  severity: ValidationSeverity;
  code: KnownValidationCode | (string & {});
  message: string;
};

export type ExpressionVariableKind = "number" | "boolean" | "string" | "image" | "list" | "computed";

export type ExpressionSymbolVariable = {
  name: string;
  kind: ExpressionVariableKind;
  elementType?: ListElementType;
  /** The formula of a `kind: "computed"` variable. */
  expression?: string;
  isGlobal: boolean;
  isPersistent: boolean;
  value?: number | string | boolean | null;
};

/**
 * A read-only system variable such as `robot.x` (stored without the `$`). Plugin
 * properties are named `<pluginId>.<name>` and carry their `pluginId`.
 */
export type ExpressionProperty = { name: string; description: string; type: string; pluginId?: string };
/** Plugin functions are named `<pluginId>.<name>` and carry their `pluginId`. */
export type ExpressionFunction = { name: string; signature: string; description: string; pluginId?: string };
/** One plugin's contributions to expressions (`GetExpressionSymbols.plugins`), names fully qualified. */
export type ExpressionPluginSymbols = {
  id: string;
  name: string;
  running: boolean;
  functions: ExpressionFunction[];
  properties: ExpressionProperty[];
};
/** An IO name such as `stb.in1` (stored without the `$`). */
export type ExpressionIoSymbol = { name: string; description: string };

/** What `GetExpressionSymbols` answers: everything an expression may reference. */
export type ExpressionSymbols = {
  variables: ExpressionSymbolVariable[];
  properties: ExpressionProperty[];
  functions: ExpressionFunction[];
  io: ExpressionIoSymbol[];
  /** Newer controllers: the plugin functions/properties above, grouped per plugin. */
  plugins?: ExpressionPluginSymbols[];
};

/** Result of `EvaluateExpression`. `ok: false` carries the evaluator's error text. */
export type ExpressionEvaluation = {
  ok: boolean;
  value?: number;
  error?: string;
  isBoolean?: boolean;
};

/** One stored revision of a built program, newest first from `GetBuiltProgramRevisions`. */
export type ProgramRevision = {
  /** The unix-ms file stem, kept as a string so it round-trips exactly. */
  id: string;
  savedUnixMs: number;
  stepCount: number;
  variableCount: number;
  /** The controller version that saved it, when known. */
  controllerVersion?: string | null;
  note?: string;
};

export type BackgroundProgramStatus = {
  id?: string;
  name: string;
  currentStep: string;
};

// ── Program cycle ─────────────────────────────────────────────────────────────

export type ProgramStatus =
  | 'Ready' | 'Starting' | 'Running' | 'Finishing'
  | 'Stopping' | 'Stopped' | 'Complete' | 'Error';

export type ProgramSummary = {
  name: string;
  description: string;
  status: ProgramStatus;
  currentStepDescription: string;
  currentStepNumber: number;
  maxStepCount: number;
  errorDescription: string;
  warningDescription: string;
  /** Times the program has been started since the controller booted. */
  runCount?: number;
  /**
   * Unix ms of the most recent start. Changes on every start, so a poller can
   * notice a run that began and finished between two polls (status reads
   * "Complete" both times — e.g. a single move whose target is already reached).
   */
  lastStartedUnixMs?: number;
  currentPointName: string;
  currentOffsetX?: number;  currentOffsetY?: number;  currentOffsetZ?: number;
  currentOffsetRX?: number; currentOffsetRY?: number; currentOffsetRZ?: number;
  currentToolOffsetX?: number;  currentToolOffsetY?: number;  currentToolOffsetZ?: number;
  currentToolOffsetRX?: number; currentToolOffsetRY?: number; currentToolOffsetRZ?: number;
  /** Id of the step most recently started (built programs). Newer controllers only. */
  currentStepId?: string | null;
  /** Why a Stopped program is paused; null while running or once finished. */
  pauseReason?: PauseReason | null;
  /** The step the program runs next on Continue (breakpoint / step mode). */
  pausedAtStepId?: string | null;
  /** The operator prompt this program waits on; null when none. */
  prompt?: ProgramPrompt | null;
  /** Flag set by mobile app — external program reads and consumes this */
  start: boolean;
  stop: boolean;
  reset: boolean;
  abort: boolean;
};

export type PauseReason = 'breakpoint' | 'step' | 'pauseStep' | 'user';

/** An operator prompt in the program status. Answer with `answerPrompt(id, button, value?)`. */
export type ProgramPrompt = {
  id: string;
  stepId: string;
  programName: string;
  title?: string | null;
  message: string;
  /** 1–4 labels; the answer's `button` is an index into this. */
  buttons: string[];
  input: PromptInput;
  /** Evaluated default input, as text. */
  default?: string | null;
  min?: number | null;
  max?: number | null;
  /** 0 = no timeout. */
  timeoutMs: number;
  /** Unix ms the prompt was shown (for the countdown). */
  shownUnixMs: number;
};

/** Options for `executeBuiltProgram` (debugging; refused by a controller without package B). */
export type ExecuteOptions = {
  /** Run from this step (enclosing loops start at iteration 0). */
  startAtStepId?: string;
  /** Pause before these steps. */
  breakpoints?: string[];
  /** Pause before every step. */
  stepMode?: boolean;
};

// ── Step catalog (GetStepCatalog — docs/program-language.md §5.2) ────────────

export type StepCategoryKey =
  | "motion" | "motionSettings" | "flow" | "variables"
  | "io" | "vision" | "background" | "comms" | "plugins";

export type FieldKind =
  | "number" | "integer" | "bool" | "enum" | "text" | "template" | "expr" | "condition"
  | "varWrite" | "varRead" | "listVar"
  | "pointRef" | "toolRef" | "localRef" | "gridRef" | "stackRef" | "routineRef" | "programRef"
  | "visionRef" | "deviceRef" | "cameraRef" | "labelRef" | "pluginRef"
  | "target" | "axes6" | "mappingOut" | "rows" | "exprMap" | "textList"
  | "steps" | "branches" | "cases" | "json";

export type FieldOption = { value: string | number; label: string };

/** Show a field only when another field's value (as text; absent = its default) is one of `in`. */
export type FieldShowIf = { field: string; in: string[] };

export type FieldSpec = {
  /** A ProgramStep property, or a composite: target, via, offset, override, toolOffset. */
  key: string;
  /** Text named-argument name; "" = positional only. */
  arg: string;
  /** 0-based positional slot in text, or null. */
  position: number | null;
  label: string;
  /** UI section (GroupCard). */
  group: string;
  kind: FieldKind | (string & {});
  unit?: string;
  /** Placeholder default; null = program default / none. */
  default: unknown;
  min?: number;
  max?: number;
  step?: number;
  options?: FieldOption[];
  /** `step.expressions` key when an expression may replace the literal. */
  exprKey: string | null;
  /** Composite fields: every expressions key their parts may use. */
  exprKeys?: string[];
  required: boolean;
  showIf?: FieldShowIf;
  help?: string;
  /** The ProgramStep properties this field stores into; absent = just `key`. */
  props?: string[];
  /** Variable pickers: number, boolean, string, image, stopwatch, list, list:<ElementType>. */
  varKinds?: string[];
  /** Not rendered by the generic editor. */
  hidden?: boolean;
};

export type StepBodyKind = "steps" | "branches" | "cases" | "tryCatch" | "mapping";

export type StepSpec = {
  type: StepType;
  category: StepCategoryKey;
  label: string;
  description: string;
  keyword: string;
  aliases: string[];
  /** Runs in a background program (false = skipped there). */
  background: boolean;
  body: StepBodyKind | null;
  syntax: string;
  /** Row summary template with {fieldKey} placeholders; empty parts dropped. */
  summary: string;
  fields: FieldSpec[];
};

export type StepCategorySpec = { key: StepCategoryKey; label: string; description: string };
export type ErrorCodeSpec = { code: string; label: string; catchable: boolean };

export type StepCatalog = {
  catalogVersion: number;
  languageVersion: number;
  categories: StepCategorySpec[];
  errorCodes: ErrorCodeSpec[];
  steps: StepSpec[];
  /** Properties every step has (not repeated per step). */
  commonFields: string[];
  /** Legacy properties no editor writes. */
  legacyFields: string[];
};

// ── Text language (SRS — docs/program-language.md §6.9) ──────────────────────

/** 1-based lines and columns; columns are UTF-16 code units (JS indexing); endCol exclusive. */
export type TextProblem = {
  line: number;
  col: number;
  endLine: number;
  endCol: number;
  severity: ValidationSeverity;
  code: string;
  message: string;
  stepId?: string;
  field?: string;
  source: "parse" | "validate";
};

/** Where a step sits in the text: lines [line, endLine], 1-based inclusive. */
export type ProgramTextMapEntry = { stepId: string; stepPath: string; line: number; endLine: number };

export type FormatProgramTextResult = { text: string; languageVersion: number; map: ProgramTextMapEntry[] };

export type ParseProgramTextResult = {
  /** False when any error-severity parse problem exists. */
  ok: boolean;
  /** The base program's metadata + parsed variables/steps, ids reconciled. */
  program?: BuiltProgram;
  problems: TextProblem[];
  map: ProgramTextMapEntry[];
};

// ── Robot info / status ───────────────────────────────────────────────────────

export type RobotInfo = {
  robotName: string;
  robotType: string;
  ipAddress: string;
  port: number;
  serialNumber: string;
  controlEndpoint: string;
};

export type Point = {
  /**
   * Stable id assigned by the controller, preserved across renames and re-teaches.
   * Program steps reference a point by this id so a rename never breaks the link.
   * Absent on points from a controller too old to send ids.
   */
  id: string
  name: string
  /** Optional free-text note: what the point is for. Edited any time; preserved across re-teach. */
  description: string
  lastUpdatedUnixMs: number
  x: number
  y: number
  z: number
  rx: number
  ry: number
  rz: number
  /**
   * Program points only: true until the point has been taught a position (added in the builder
   * with a name but not yet jogged to). Global library points are always taught. Not sent to the
   * controller for global points.
   */
  untaught?: boolean
}

export type Tool = {
  /** Stable id (rename-proof) — program steps link by this; name is a display/convenience alias. */
  id?: string
  name: string
  description: string
  lastUpdatedUnixMs: number
  x: number
  y: number
  z: number
  rx: number
  ry: number
  rz: number
  /** Optional 3D model that rides the flange when this tool is active (meshes / mount transform /
   * moving parts — the shape the cell viewer reads). Lives on the Tool so it travels with it. */
  model?: Record<string, unknown> | null
  /** Optional thumbnail image (data URL) shown on the Tools list + editor — an auto iso view of the
   * tool on the robot, or the user's own image / a saved preview view. */
  thumbnail?: string | null
}

export type Local = {
  /** Stable id (rename-proof) — program steps link by this; name is a display/convenience alias. */
  id?: string
  name: string
  description: string
  lastUpdatedUnixMs: number
  x: number
  y: number
  z: number
  rx: number
  ry: number
  rz: number
}

/** How a grid was set up — drives whether editing a corner re-fits it. */
export type GridMethod = "2pt" | "3pt" | "4pt" | "manual";

/** A grid's taught corner: a reference to a global point plus which corner it is. */
export type GridCorner = {
  /** "A" (the base/origin) | "B" | "C" | "D". */
  role: "A" | "B" | "C" | "D";
  pointId: string;
  pointName: string;
};

export type Grid = {
  id: string;
  name: string;
  /** Optional free-text note: what the grid is, where/how to teach it. */
  description?: string;
  basePointName: string;
  /** Stable id of the base point — resolved id-first so a renamed base still works. */
  basePointId?: string;
  rowOffsetX: number; rowOffsetY: number; rowOffsetZ: number;
  colOffsetX: number; colOffsetY: number; colOffsetZ: number;
  rowCount?: number;
  colCount?: number;
  rotation: number;
  /** "2pt" | "3pt" | "4pt" | "manual" — absent on old grids (treated as manual). */
  method?: GridMethod;
  /** 2-point only: which side of the first row the next row lies on. */
  rowSide?: "left" | "right";
  /** The taught corner points this grid was fitted from; empty/absent for a manual grid. */
  corners?: GridCorner[];
  lastUpdatedUnixMs: number;
};

export type GridPoint = {
  gridId: string;
  rowIndex?: number;
  colIndex?: number;
  gridIndex?: number;
  useGridIndex: boolean;
};

export type RobotStack = {
  id: string;
  name: string;
  basePointName: string;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  maxCount?: number;
  lastUpdatedUnixMs: number;
};

export type StackPoint = {
  stackId: string;
  index?: number;
};

export type RobotStatus = {
  connected: boolean,
  moving: boolean,
  wasHomed: boolean,
  // Per-joint referenced state [J1/X, Horizontal/Y, Vertical/Z, J4/RZ] — a joint is
  // referenced once homed or set to a known value; wasHomed is all four.
  jointReferenced: boolean[],
  lastPointUpdate: number,

  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,

  // TCP position expressed in the active local's frame (equals world when none)
  localX: number,
  localY: number,
  localZ: number,
  localRZ: number,

  targetX: number,
  targetY: number,
  targetZ: number,
  targetRx: number,
  targetRy: number,
  targetRz: number,

  // Joint-space values (ASTRO: J1=base rotation °, J2=radial arm reach mm, J3=vertical mm, J4=EOAT rotation °)
  joint1Angle: number,
  joint2X:     number,   // radial reach (CoreXY stage cartesian.x)
  joint2Z:     number,   // vertical height (CoreXY stage cartesian.z)
  joint4Angle: number,
  /** Joint 4 drives something other than the tool. */
  joint4Separate?: boolean,

  poseX: number,
  poseY: number,
  poseZ: number,
  poseRx: number,
  poseRy: number,
  poseRz: number,

  speedS: number,
  accelS: number,
  decelS: number,

  speedJ: number,
  accelJ: number,
  decelJ: number,

  input1: boolean,
  input2: boolean,
  input3: boolean,
  input4: boolean,

  output1: boolean,
  output2: boolean,
  output3: boolean,
  output4: boolean,

  homingState: string,
  driverConnected: boolean,
  driverOk: boolean,
  /** Motion board kind ("STB4100" | "SerialStepper"); older controllers omit it (= STB4100). */
  motionDriver?: string,
  /** Serial step board variant from its firmware ("uno" = Uno + CNC Shield); null until seen. */
  motionBoard?: string | null,

  // Merged in RobotConnectService from the cached GetPrograms summary + the per-poll
  // activePrograms live block; the controller no longer sends the full list every poll.
  programs: ProgramSummary[],
  lastProgramUpdate: number,
  /** Additive (GetStatus.plugins): lets the IO index show a badge without extra calls. */
  plugins?: PluginStatusEntry[],

  lastToolUpdate: number,
  activeTool: string,

  lastLocalUpdate: number,
  activeLocal: string,

  lastBuiltProgramUpdate: number,
  lastGridUpdate: number,
  lastStackUpdate: number,
  version: string,
  isLinux: boolean,
  backgroundPrograms: BackgroundProgramStatus[],
  speedOverridePercent: number,

  // Joint soft-limit fault state
  faulted: boolean,
  faultJoint: number,       // 0..3 joint index (0=J1, 1=J2, 2=J3, 3=J4), -1 = none
  faultDirection: number,   // +1 = the "increase" button worsens it, -1 = the "decrease" button worsens it
  faultMessage: string,
  limitBypass: boolean,
  jointLimitsEnabled: boolean,
  robotType: string,        // "ASTRO" | "CNC4Axis" — drives joint labelling

  // Hardwired e-stop + alarm history (controller docs/estop.md). Optional: older controllers omit them.
  estopEnabled?: boolean,
  estopActive?: boolean,
  estopLatched?: boolean,
  estopInput?: boolean | null,
  estopInputHealthy?: boolean | null,
  estopSourceOnline?: boolean,
  estopSource?: string,
  estopReason?: string | null,
  activeAlarmCount?: number,
  lastAlarmUpdate?: number,

  // Live aux-axis positions, keyed "<deviceId>:<axisIndex>" (mm for a linear axis, else raw steps),
  // and the part count held per Silo-role axis. Broadcast every status poll so the aux controls and
  // the 3D viewer track a move live. Optional: older controllers omit them.
  auxAxes?: Record<string, number>,
  siloCounts?: Record<string, number>,
}

export function createDefaultStatus(): RobotStatus {
  return {
    connected: false,
    moving: false,
    wasHomed: false,
    jointReferenced: [false, false, false, false],
    lastPointUpdate: 0,
    x: 0,
    y: 0,
    z: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    localX: 0,
    localY: 0,
    localZ: 0,
    localRZ: 0,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    targetRx: 0,
    targetRy: 0,
    targetRz: 0,
    joint1Angle: 0,
    joint2X:     0,
    joint2Z:     0,
    joint4Angle: 0,
    poseX: 0,
    poseY: 0,
    poseZ: 0,
    poseRx: 0,
    poseRy: 0,
    poseRz: 0,
    speedS: 0,
    accelS: 0,
    decelS: 0,
    speedJ: 0,
    accelJ: 0,
    decelJ: 0,
    input1: false,
    input2: false,
    input3: false,
    input4: false,

    output1: false,
    output2: false,
    output3: false,
    output4: false,

    homingState: "WaitingForStart",
    driverConnected: false,
    driverOk: false,

    programs: [],
    lastProgramUpdate: 0,

    lastToolUpdate: 0,
    activeTool: "",

    lastLocalUpdate: 0,
    activeLocal: "",

    lastBuiltProgramUpdate: 0,
    lastGridUpdate: 0,
    lastStackUpdate: 0,
    version: "0.0.0",
    isLinux: false,
    backgroundPrograms: [],
    speedOverridePercent: 100,
    faulted: false,
    faultJoint: -1,
    faultDirection: 0,
    faultMessage: "",
    limitBypass: false,
    jointLimitsEnabled: false,
    robotType: "ASTRO",
  };
}


// ── Plugins (docs/plugins.md §2, §3, §7) ─────────────────────────────────────

export type PluginState =
  | 'disabled' | 'stopped' | 'installing' | 'starting'
  | 'running' | 'degraded' | 'crashed' | 'error';

/** Plugin-reported health (`status` event); independent of the process state. */
export type PluginStatusState = 'ok' | 'degraded' | 'error';

export type PluginRuntime = 'python' | 'dotnet' | 'exe' | 'external';

/** One entry of GetStatus.plugins. */
export type PluginStatusEntry = {
  id: string;
  name: string;
  state: PluginState;
  statusState?: PluginStatusState | '' | null;
};

export type PluginParamType = 'number' | 'boolean' | 'string' | 'enum' | 'point' | 'list' | 'image' | 'variable';
export type PluginOutputType = 'number' | 'boolean' | 'string' | 'point' | 'list' | 'image';

export type PluginParamDef = {
  key: string;
  label: string;
  type: PluginParamType;
  default?: unknown;
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
  required?: boolean;
  help?: string;
};

export type PluginOutputDef = {
  key: string;
  label: string;
  type: PluginOutputType;
};

export type PluginStepDef = {
  id: string;
  label: string;
  description?: string;
  params?: PluginParamDef[];
  outputs?: PluginOutputDef[];
  timeoutMs?: number;
  cancellable?: boolean;
};

export type PluginFunctionDef = {
  name: string;
  signature?: string;
  description?: string;
  minArgs?: number;
  maxArgs?: number;
  timeoutMs?: number;
};

export type PluginPropertyDef = {
  name: string;
  description?: string;
  type?: 'number' | 'boolean';
};

export type PluginConfigFieldType = 'string' | 'password' | 'number' | 'boolean' | 'enum';

export type PluginConfigField = {
  key: string;
  label?: string;
  type: PluginConfigFieldType;
  default?: string | number | boolean;
  help?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  required?: boolean;
};

export type PluginManifest = {
  id: string;
  name: string;
  version?: string;
  description?: string;
  author?: string;
  protocolVersion?: number;
  runtime?: PluginRuntime;
  entry?: string;
  args?: string[];
  autoStart?: boolean;
  configSchema?: PluginConfigField[];
  steps?: PluginStepDef[];
  functions?: PluginFunctionDef[];
  properties?: PluginPropertyDef[];
  /**
   * A custom GUI the plugin ships; shown in a WebView on the plugin detail page. `params` are
   * settings a display-page Plugin block can set (passed to the page as its URL query string).
   */
  ui?: { entry: string; title?: string; params?: PluginParamDef[] };
};

export type PluginSummary = {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  runtime: PluginRuntime;
  state: PluginState;
  message: string;
  enabled: boolean;
  connected: boolean;
  pid: number;
  startedUnixMs: number;
  restartCount: number;
  lastExitCode?: number | null;
  stepCount: number;
  functionCount: number;
  propertyCount: number;
  hasConfig: boolean;
  statusState: PluginStatusState | '' | null;
  statusMessage: string;
};

export type PluginConfigValues = Record<string, string | number | boolean>;

export type PluginDetail = PluginSummary & {
  manifest: PluginManifest;
  config: PluginConfigValues;
  /** Present for runtime `external` only. */
  token?: string;
  properties: Record<string, number>;
  logTail: string[];
};

/** GetPluginContributions: everything the builder needs in one call. */
export type PluginStepContribution = { pluginId: string; pluginName: string; running: boolean; step: PluginStepDef };
export type PluginFunctionContribution = { pluginId: string; pluginName: string; running: boolean; function: PluginFunctionDef };
export type PluginPropertyContribution = { pluginId: string; pluginName: string; running: boolean; property: PluginPropertyDef; value?: number };

export type PluginContributions = {
  steps: PluginStepContribution[];
  functions: PluginFunctionContribution[];
  properties: PluginPropertyContribution[];
};

export type PluginLogPage = {
  id: string;
  totalCount: number;
  start: number;
  logs: string[];
};

/** Where a G-code file's X0 Y0 Z0 is (a GcodeProgram step's own fields). */
export type GcodeZeroFields = Pick<ProgramStep, "gcodeZero" | "localId" | "localName">;

/** What a G-code file's A drives (a GcodeProgram step's own fields). */
export type GcodeAxisFields = Pick<ProgramStep, "gcodeAxis" | "auxDeviceId" | "auxAxisIndex">;

/** What the controller makes of a G-code file (ValidateGcodeFile). Paths are flat x,y,x,y… lists. */
export type GcodeCheck = {
  valid: boolean;
  /** The first line that cannot be run. */
  error?: string | null;
  line?: number;
  lines: number;
  moves: number;
  seconds: number;
  notes: string[];
  min?: number[] | null;
  max?: number[] | null;
  cutPaths: number[][];
  rapidPaths: number[][];
  /** What A is measured in. */
  axisUnit?: "deg" | "mm";
  /** The run in 3D (missing on an older controller). */
  path?: { fields: string[]; data: number[]; /** What A drives. */ axis?: "tool" | "joint4" | "aux"; zero: { x: number; y: number; z: number; rx: number; ry: number; rz: number } } | null;
};
