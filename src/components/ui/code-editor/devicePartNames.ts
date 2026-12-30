import type { AuxDeviceState, IoDeviceState } from "@/src/models/robotModels";
import type { SrsNames } from "./srsCompletions";

/** A name as one part of a path: every run of characters an identifier cannot hold is one `_` (controller DeviceParts.Segment). */
function segment(name: string | undefined, trim = true): string | null {
  let s = (name ?? "").trim().replace(/[^A-Za-z0-9_]+/g, "_");
  if (trim) s = s.replace(/^_+|_+$/g, "");
  return /[A-Za-z0-9]/.test(s) ? s : null;
}

/** The pins and axes as programs write them: `$io.Arduino_Nano.Load_Cell`, `$aux.Feeder.Lift`. */
export function devicePartNames(io: IoDeviceState[], aux: AuxDeviceState[]): Pick<SrsNames, "loadCells" | "axes" | "outputs"> {
  const pins = (type: string) => io.flatMap(d => (d.pins ?? []).filter(p => p.type === type && segment(p.name) && segment(d.name))
    .map(p => `$io.${segment(d.name, false)}.${segment(p.name, false)}`));
  const axes = aux.flatMap(d => d.axes.map(a => {
    const name = segment(a.name);
    return `$aux.${segment(d.deviceName) ?? d.deviceId}.${name && !/^(\d+|moving)$/i.test(name) ? name : a.axisIndex}`;
  }));
  const outputs = [...pins("Output"), ...[1, 2, 3, 4].map(n => `$stb.out${n}`), ...[1, 2, 3, 4].map(n => `$relay.${n}`)];
  return { loadCells: [...new Set(pins("LoadCell"))], axes: [...new Set(axes)], outputs: [...new Set(outputs)] };
}
