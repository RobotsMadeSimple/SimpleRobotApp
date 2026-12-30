import { useEffect, useState } from "react";
import type { GcodeAxisFields, GcodeCheck, GcodeZeroFields } from "@/src/models/robotModels";
import { robotClient } from "@/src/services/RobotConnectService";

export type GcodeCheckState = {
  /** The latest answer; kept while a newer check runs. */
  check: GcodeCheck | null;
  checking: boolean;
  /** The check itself failed (an older controller, a lost connection). */
  failure: string | null;
};

const IDLE: GcodeCheckState = { check: null, checking: false, failure: null };

/**
 * Has the controller read the G-code (a stored file, or text being written) half a second after the
 * last change. Null source = nothing to check. `path` also asks for the path in 3D.
 */
export function useGcodeCheck(source: { name?: string; text?: string } | null, fields: GcodeZeroFields & GcodeAxisFields, path = false): GcodeCheckState {
  const [state, setState] = useState<GcodeCheckState>(IDLE);
  const { name, text } = source ?? {};
  const { gcodeZero, localId, localName, gcodeAxis, auxDeviceId, auxAxisIndex } = fields;
  const empty = !name && !text?.trim();

  useEffect(() => {
    if (empty) return;
    let live = true;
    const t = setTimeout(() => {
      setState(s => ({ ...s, checking: true }));
      robotClient.checkGcode({ name, text, gcodeZero, localId, localName, gcodeAxis, auxDeviceId, auxAxisIndex, path })
        .then(check => { if (live) setState({ check, checking: false, failure: null }); })
        .catch(e => { if (live) setState({ check: null, checking: false, failure: describe(e) }); });
    }, 500);
    return () => { live = false; clearTimeout(t); };
  }, [empty, name, text, gcodeZero, localId, localName, gcodeAxis, auxDeviceId, auxAxisIndex, path]);

  return empty ? IDLE : state;
}

function describe(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  return /unknown ?command/i.test(message)
    ? "This controller doesn't run G-code yet. Update it to use this program."
    : message;
}
