// The robot's motion board as the I/O page shows it: its name and the inputs/outputs it really has.
// Picked from the controller status: `motionDriver` (STB4100 | SerialStepper) and, for a serial
// step board, `motionBoard` from its firmware handshake ("uno" = Uno + CNC Shield, "anet").
// Input/output n here is the controller's Input n / Output n (status input1..4 / output1..4).

export interface MotionBoardPin {
  /** Controller channel (1-based): Input n / Output n. */
  n: number;
  /** What the board's silkscreen calls it. */
  label: string;
  /** Where it is on the board (header + Arduino pin). */
  pin: string;
}

export interface MotionBoardInfo {
  name: string;
  /** Fits a small button ("CNC Shield"). */
  shortName: string;
  subtitle: string;
  /** One line on what the board is and how its I/O behaves. */
  about: string;
  inputs: MotionBoardPin[];
  outputs: MotionBoardPin[];
}

const STB4100: MotionBoardInfo = {
  name: "STB4100",
  shortName: "STB4100",
  subtitle: "STB4100 · USB HID",
  about: "Robot's built-in I/O board · USB HID",
  inputs:  [1, 2, 3, 4].map(n => ({ n, label: `Input ${n}`,  pin: `STB4100 · Input ${n}` })),
  outputs: [1, 2, 3, 4].map(n => ({ n, label: `Output ${n}`, pin: `STB4100 · Output ${n}` })),
};

// Matches SimpleArduino/Motion/StepStreamDriver (Uno + CNC Shield V3 map). Inputs are the shield's
// end-stop / control headers (pulled up, a switch to GND = on); outputs are 5 V logic pins, so
// drive a relay or MOSFET module from them, not a load.
const CNC_SHIELD: MotionBoardInfo = {
  name: "Arduino CNC Shield",
  shortName: "CNC Shield",
  subtitle: "Uno + CNC Shield V3 · USB serial",
  about: "Arduino Uno + CNC Shield V3 · USB serial",
  inputs: [
    { n: 1, label: "X Limit", pin: "X end-stop header · D9" },
    { n: 2, label: "Y Limit", pin: "Y end-stop header · D10" },
    { n: 3, label: "Z Limit", pin: "Z end-stop header · D11" },
    { n: 4, label: "Abort",   pin: "Abort header · A0" },
  ],
  outputs: [
    { n: 1, label: "CoolEn", pin: "Coolant enable header · A3 · 5 V logic" },
    { n: 2, label: "SDA",    pin: "SDA header · A4 · 5 V logic" },
    { n: 3, label: "SCL",    pin: "SCL header · A5 · 5 V logic" },
  ],
};

const ANET: MotionBoardInfo = {
  name: "Anet V1.5",
  shortName: "Anet",
  subtitle: "Anet 3D printer board · USB serial",
  about: "Anet V1.0 / V1.5 printer board · USB serial",
  inputs: [
    { n: 1, label: "X Stop", pin: "X-STOP header · D18" },
    { n: 2, label: "Y Stop", pin: "Y-STOP header · D19" },
    { n: 3, label: "Z Stop", pin: "Z-STOP header · D20" },
  ],
  outputs: [
    { n: 1, label: "Fan",    pin: "FAN · 12 V MOSFET" },
    { n: 2, label: "Hotend", pin: "Hotend · 12 V MOSFET" },
    { n: 3, label: "Bed",    pin: "Bed · 12 V MOSFET" },
  ],
};

/** The motion board for this status. A serial step board that hasn't reported its type yet is
 *  taken to be the Uno + CNC Shield (the common build). */
export function motionBoardInfo(motionDriver?: string | null, motionBoard?: string | null): MotionBoardInfo {
  if (motionDriver !== "SerialStepper") return STB4100;
  return motionBoard === "anet" ? ANET : CNC_SHIELD;
}
