import { useEffect, useRef, useState } from "react";

import { useConnected } from "@/src/providers/RobotProvider";
import { robotClient } from "@/src/services/RobotConnectService";

import type { Cell3DPiece } from "./bridge";
import type { Cell3DFeed } from "./useCell3DFeed";

/**
 * Drives the checkers pieces on the board from the checkers plugin's live game state. When the active
 * cell carries a board fixture, it polls the plugin for the 32-dark-square board (0 empty, ±1 man,
 * ±2 king — white +, black −) and turns it into disc placements in the robot base frame, using the
 * board fixture's own placement so the pieces follow it if it is moved in the scene editor.
 *
 * Read path: the plugin's read-only `getBoard` action returns the full board view WITHOUT touching the
 * GUI selection. (The old poll used `tapSquare` with index −1, but that is the plugin's deselect
 * command, so it cleared a square the user had just tapped on the plugin page.)
 */
const BOARD_FIXTURE_ID = "checker-board";
const PLUGIN_ID = "checkers";
const SQUARE_MM = 32;
const BOARD_TOP_MM = 9.2;         // board thickness (piece rests on top)
const POLL_MS = 800;

const WHITE: [number, number, number] = [232, 231, 226];
const BLACK: [number, number, number] = [38, 40, 46];

/** Playable dark-square index 0..31 → (row, col) on the 8×8 board (CheckersEngine.IdxToRc). */
function idxToRc(i: number): [number, number] {
  const r = Math.floor(i / 4);
  const c = 2 * (i % 4) + (r % 2 === 0 ? 1 : 0);
  return [r, c];
}

export function useCheckersBoard(feed: Cell3DFeed): Cell3DPiece[] {
  const connected = useConnected();
  const [pieces, setPieces] = useState<Cell3DPiece[]>([]);

  // The board fixture's placement (so pieces ride it). null ⇒ this cell has no checkers board.
  const board = feed.cell?.fixtures?.find(f => f.id === BOARD_FIXTURE_ID && f.enabled !== false);
  const tf = board?.transform;
  const tfKey = board ? JSON.stringify(tf ?? {}) : "";

  const tfRef = useRef(tf);
  useEffect(() => { tfRef.current = tf; }, [tf]);

  useEffect(() => {
    let cancelled = false;
    if (!connected || !board) {
      // Clear off the synchronous effect path (no cascading render).
      Promise.resolve().then(() => { if (!cancelled) setPieces(p => (p.length ? [] : p)); });
      return () => { cancelled = true; };
    }

    const toWorld = (row: number, col: number) => {
      const t = tfRef.current ?? {};
      const lx = (col - 3.5) * SQUARE_MM;
      const ly = (row - 3.5) * SQUARE_MM;
      const rad = ((t.rz ?? 0) * Math.PI) / 180;
      const cos = Math.cos(rad), sin = Math.sin(rad);
      return {
        x: (t.x ?? 0) + lx * cos - ly * sin,
        y: (t.y ?? 0) + lx * sin + ly * cos,
        z: (t.z ?? 0) + BOARD_TOP_MM,
      };
    };

    const poll = async () => {
      try {
        const ack = (await robotClient.sendCommand("InvokePluginAction", {
          id: PLUGIN_ID, action: "getBoard",
        })) as { result?: { board?: number[] }; board?: number[] };
        const arr = ack?.result?.board ?? ack?.board;
        if (cancelled || !Array.isArray(arr)) return;
        const next: Cell3DPiece[] = [];
        for (let i = 0; i < arr.length && i < 32; i++) {
          const v = arr[i];
          if (!v) continue;
          const [row, col] = idxToRc(i);
          // The plugin's playable squares are the opposite parity to the board model's, so mirror the
          // column to land each piece on a real dark square (and match the Load/Clear programs).
          const p = toWorld(row, 7 - col);
          next.push({ ...p, color: v > 0 ? WHITE : BLACK, king: Math.abs(v) === 2 });
        }
        setPieces(next);
      } catch {
        // Plugin not running / action failed: no pieces (don't churn).
        if (!cancelled) setPieces(p => (p.length ? [] : p));
      }
    };

    poll();
    const timer = setInterval(poll, POLL_MS);
    return () => { cancelled = true; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, !!board, tfKey]);

  return pieces;
}
