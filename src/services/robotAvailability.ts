import { useIsFocused } from "expo-router";
import { useEffect, useSyncExternalStore } from "react";
import type { RobotInfo } from "@/src/models/robotModels";
import { type AddressAnswer, askWho } from "./addressIdentity";
import type { Endpoint } from "./addressPick";
import { knownEndpoints, robotKey } from "./connectionStore";

// Which of the listed robots can be reached right now, and on which address. While the connection
// screen is open every known address of every robot is asked who it is; the best-ranked one that
// answers as that robot (LAN before VPN, see rankEndpoints) is the one to connect on.

/** Time between rounds of checks. */
const CHECK_EVERY_MS = 5000;
/** A robot that was reachable is only shown as gone after this many failed rounds in a row, so one
 *  lost packet doesn't blink the card. */
const MISSES_TO_OFFLINE = 2;
/** How long a found address is good enough to connect on without probing again. */
const FRESH_MS = 20_000;

export type AddressStatus = Endpoint & { answer: AddressAnswer | null };

export type Availability = {
  state: "checking" | "online" | "offline";
  /** The address to connect on; set while online. */
  best: Endpoint | null;
  /** Every address tried, best first. answer null = not known yet. */
  addresses: AddressStatus[];
  /** When `best` was last confirmed. */
  confirmedAt: number;
  misses: number;
};

const UNKNOWN: Availability = { state: "checking", best: null, addresses: [], confirmedAt: 0, misses: 0 };

let snapshot: ReadonlyMap<string, Availability> = new Map();
const listeners = new Set<() => void>();
const checking = new Set<string>();

function put(key: string, a: Availability) {
  const next = new Map(snapshot);
  next.set(key, a);
  snapshot = next;
  listeners.forEach(l => l());
}

const same = (a: Endpoint, b: Endpoint) => a.host === b.host && a.port === b.port;

async function check(robot: RobotInfo) {
  const key = robotKey(robot);
  if (checking.has(key)) return; // the last round is still waiting on a slow address
  checking.add(key);
  try {
    const endpoints = await knownEndpoints(robot);
    const before = snapshot.get(key) ?? UNKNOWN;
    const answers: (AddressAnswer | null)[] = endpoints.map(() => null);

    const publish = (done: boolean) => {
      const at = answers.findIndex(a => a?.ok);
      const addresses = endpoints.map((e, i): AddressStatus => ({
        ...e,
        // Keep showing the last answer until this round's is in.
        answer: answers[i] ?? before.addresses.find(x => same(x, e))?.answer ?? null,
      }));
      if (at >= 0) {
        // Until the round is over a better address may still answer: stay on the one in use.
        const kept = !done && before.best && endpoints.some((e, i) => same(e, before.best!) && answers[i] === null);
        put(key, { state: "online", best: kept ? before.best : endpoints[at], addresses, confirmedAt: Date.now(), misses: 0 });
      } else if (done) {
        const misses = before.misses + 1;
        const gone = before.state !== "online" || misses >= MISSES_TO_OFFLINE;
        put(key, { ...before, state: gone ? "offline" : "online", best: gone ? null : before.best, addresses, misses });
      }
    };

    await Promise.all(endpoints.map(async (e, i) => {
      answers[i] = await askWho(e.host, e.port, robot.serialNumber);
      if (answers[i]!.ok) publish(false);
    }));
    publish(true);
    const now = snapshot.get(key);
    if (now && now.state !== before.state) {
      console.log("[Availability]", robot.robotName, now.state,
        endpoints.map((e, i) => `${e.host}:${e.port} ${answers[i]?.ok ? `${answers[i]!.ms} ms` : answers[i]?.other ?? answers[i]?.reason ?? "no answer"}`).join("; "));
    }
  } finally {
    checking.delete(key);
  }
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const read = () => snapshot;

/** Keeps checking `robots` while this screen is in front. Mount it once, on the connection screen. */
export function useAvailabilityChecks(robots: RobotInfo[]) {
  const focused = useIsFocused();
  // Re-run when a robot or one of its addresses is added, not on every status tick.
  const list = robots.map(r => `${robotKey(r)}@${r.ipAddress}:${r.port}`).join("|");
  useEffect(() => {
    if (!focused || !list) return;
    const run = () => robots.forEach(r => { void check(r); });
    run();
    const t = setInterval(run, CHECK_EVERY_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused, list]);
}

/** What is known about one robot; "checking" until its first round is over. */
export function useAvailability(robot: RobotInfo): Availability {
  return useSyncExternalStore(subscribe, read, read).get(robotKey(robot)) ?? UNKNOWN;
}

export function useAllAvailability(): (robot: RobotInfo) => Availability {
  const map = useSyncExternalStore(subscribe, read, read);
  return robot => map.get(robotKey(robot)) ?? UNKNOWN;
}

/** The address just found to work for this robot, if the check is recent. */
export function confirmedAddress(robot: RobotInfo): Endpoint | null {
  const a = snapshot.get(robotKey(robot));
  return a?.best && Date.now() - a.confirmedAt < FRESH_MS ? a.best : null;
}
