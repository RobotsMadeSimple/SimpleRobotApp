import { useSyncExternalStore } from "react";

// How long the app has been trying to reach the selected robot. One clock for the whole app: every
// tab has its own "Connecting" card, and they must all show the same time and the same advice.

let since: number | null = null;
let seconds = 0;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

function tick() {
  const next = since === null ? 0 : Math.max(0, Math.floor((Date.now() - since) / 1000));
  if (next === seconds) return;
  seconds = next;
  listeners.forEach(l => l());
}

/** A new attempt: the user picked a robot or pressed Retry, or the connection just dropped. */
export function startConnecting() {
  since = Date.now();
  tick();
}

export function stopConnecting() {
  since = null;
  tick();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  tick(); // the clock stands still while nobody is looking
  timer ??= setInterval(tick, 250);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) { clearInterval(timer); timer = null; }
  };
}

const get = () => seconds;

/** Seconds since the current connection attempt began (0 when connected). */
export function useConnectingSeconds(): number {
  return useSyncExternalStore(subscribe, get, get);
}
