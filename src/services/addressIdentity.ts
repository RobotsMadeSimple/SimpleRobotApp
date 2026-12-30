// Asks an address which robot it is. A plain HTTP request would count anything that answers there (a
// router, or another robot that was given this address since) as this robot; the controller's own
// GetRobotInfo command does not.

export type AddressAnswer = {
  /** This robot answered here. */
  ok: boolean;
  /** How long it took, in ms. */
  ms: number;
  /** A controller answered, but it is this other robot. */
  other?: string;
  /** Why there was no answer, as far as the system says. */
  reason?: string;
};

const TIMEOUT_MS = 3000;

export function askWho(host: string, port: number, serialNumber?: string, timeoutMs = TIMEOUT_MS): Promise<AddressAnswer> {
  const started = Date.now();
  return new Promise(resolve => {
    let ws: WebSocket | null = null;
    let settled = false;
    const finish = (answer: Omit<AddressAnswer, "ms">) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws?.close(); } catch { /* never opened */ }
      resolve({ ...answer, ms: Date.now() - started });
    };
    const timer = setTimeout(() => finish({ ok: false, reason: "timed out" }), timeoutMs);
    try {
      ws = new WebSocket(`ws://${host}:${port}/control`);
    } catch {
      finish({ ok: false }); // not a usable address
      return;
    }
    ws.onopen = () => {
      try { ws!.send(JSON.stringify({ type: "Command", id: "who", command: "GetRobotInfo", params: {} })); }
      catch { finish({ ok: false }); }
    };
    ws.onmessage = e => {
      let m: any;
      try { m = JSON.parse(String(e.data)); } catch { return; }
      if (m?.type !== "ack" || m.id !== "who") return;
      const wanted = (serialNumber ?? "").trim();
      const serial = String(m.serialNumber ?? "").trim();
      if (wanted && serial && wanted !== serial) finish({ ok: false, other: String(m.robotName || "another robot") });
      else finish({ ok: true });
    };
    // React Native puts the native failure in `message` / `reason`; browsers say nothing.
    ws.onerror = e => finish({ ok: false, reason: (e as { message?: string }).message });
    ws.onclose = e => finish({ ok: false, reason: (e as { reason?: string }).reason });
  });
}
