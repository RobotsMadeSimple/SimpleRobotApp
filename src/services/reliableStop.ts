import { getSelectedRobot } from "@/src/connections/robotState";
import { robotClient } from "@/src/services/RobotConnectService";

/**
 * Stops that must arrive. An auxiliary axis started with a continuous jog keeps turning until the
 * controller is told to stop it, and a held output stays on, so a stop that wasn't acknowledged is
 * sent again: every second while connected, and as soon as the same robot is back after a dropped
 * connection. It lives outside any screen so it survives leaving the page.
 *
 * It can't help when the app itself is gone (crash, killed, flat battery).
 */
type Owed = { robot: string; send: () => Promise<unknown>; refused: number };

/** The controller answered with an error this many times: sending it again won't change that. */
const MAX_REFUSALS = 5;

const owed = new Map<string, Owed>();
let timer: ReturnType<typeof setInterval> | null = null;

function robotKey(): string {
  const r = getSelectedRobot();
  return r ? r.serialNumber || `${r.ipAddress}:${r.port}` : "";
}

function attempt(key: string, entry: Owed) {
  if (!robotClient.connected || entry.robot !== robotKey()) return;
  entry.send().then(
    () => { if (owed.get(key) === entry) owed.delete(key); settle(); },
    reason => {
      // Lost on the way: tried again on the next pass.
      if (/timed out|disconnected|not connected/i.test(String(reason))) return;
      if (++entry.refused >= MAX_REFUSALS && owed.get(key) === entry) { owed.delete(key); settle(); }
    },
  );
}

const flush = () => { for (const [key, entry] of [...owed]) attempt(key, entry); };

function settle() {
  if (owed.size === 0 && timer) { clearInterval(timer); timer = null; }
}

let wasConnected = false;
robotClient.onStatus(s => {
  if (s.connected && !wasConnected && owed.size > 0) flush();
  wasConnected = s.connected;
});

/** Send a stop now and keep trying until it is acknowledged. */
export function sendReliableStop(key: string, send: () => Promise<unknown>) {
  const entry: Owed = { robot: robotKey(), send, refused: 0 };
  owed.set(key, entry);
  attempt(key, entry);
  timer ??= setInterval(flush, 1000);
}

/** The same thing was started again, so an older stop for it must not arrive later. */
export function cancelReliableStop(key: string) {
  owed.delete(key);
  settle();
}
