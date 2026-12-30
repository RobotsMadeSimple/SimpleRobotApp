import type { BuiltProgram, GcodeCheck } from "@/src/models/robotModels";
import { robotClient } from "@/src/services/RobotConnectService";

// G-code programs: ordinary robot programs with one G-code step. The code itself is a file on the
// robot (/gcode) that belongs to the program, so a large one is not sent with every program list.

/** Made (and edited) as G-code. One opened as blocks and saved there becomes a normal program. */
export function isGcodeProgram(p: BuiltProgram | null | undefined): boolean {
  return !!p && p.editorMode === "gcode" && p.steps.length === 1 && p.steps[0].type === "GcodeProgram";
}

/** The page that edits this program. */
export function editProgramHref(name: string, program: BuiltProgram | null | undefined): string {
  return `/program/${isGcodeProgram(program) ? "gcode-editor" : "builder"}?name=${encodeURIComponent(name)}`;
}

/** The program's monitor page: where its editor goes back to. */
export const monitorProgramHref = (name: string): string => `/(tabs)/program/monitor-program?name=${encodeURIComponent(name)}`;

const EXTENSIONS = [".nc", ".gcode", ".tap", ".ngc", ".cnc", ".txt"];
/** What the robot stores (a .cnc is kept as .nc). */
const STORED = [".nc", ".gcode", ".tap", ".ngc", ".txt"];

const extensionOf = (fileName: string) => /\.[^.]+$/.exec(fileName.toLowerCase())?.[0] ?? "";

/** Is this file G-code (rather than a program script)? Decided by its name, else by its text. */
export function looksLikeGcode(fileName: string, text: string): boolean {
  if (/^\s*(#!srs|@program)/m.test(text.slice(0, 2000))) return false;
  const ext = extensionOf(fileName);
  if (ext === ".srs") return false;
  if (ext !== ".txt" && EXTENSIONS.includes(ext)) return true;
  return /^\s*(N\d+\s*)?[GM]\d+/im.test(text.slice(0, 5000));
}

/** A file name for the program's G-code that no other file on the robot has. */
export async function newGcodeFileName(programName: string): Promise<string> {
  const base = programName.trim().replace(/[^\w .-]+/g, "_").replace(/\.+$/, "").slice(0, 60) || "program";
  const taken = new Set((await robotClient.listGcodeFiles()).map(f => f.toLowerCase()));
  for (let i = 1; ; i++) {
    const name = i === 1 ? `${base}.nc` : `${base} ${i}.nc`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/** A valid stored name for a file picked on this device. */
export function storedGcodeName(fileName: string): string {
  const ext = extensionOf(fileName);
  return STORED.includes(ext) ? fileName : `${ext === ".cnc" ? fileName.slice(0, -4) : fileName}.nc`;
}

/** Deletes a program, and its G-code file when no other program runs that file. */
export async function deleteProgram(name: string, programs: BuiltProgram[]): Promise<void> {
  const program = programs.find(p => p.name === name);
  await robotClient.deleteBuiltProgram(name);
  const file = isGcodeProgram(program) ? program!.steps[0].gcodeFile : undefined;
  if (!file) return;
  const quoted = `"gcodeFile":${JSON.stringify(file)}`;
  const used = programs.some(p => p.name !== name && JSON.stringify(p.steps).includes(quoted));
  if (!used) await robotClient.deleteGcodeFile(file).catch(() => {});
}

// ── A picked file on its way to the editor page (too large for a route parameter) ──

let draft: { fileName: string; text: string } | null = null;
export function setGcodeDraft(d: { fileName: string; text: string } | null) { draft = d; }
/** The picked file, once. */
export function takeGcodeDraft() { const d = draft; draft = null; return d; }

/** "124 moves · about 3 min 20 s · 50 × 40 × 5 mm". */
export function gcodeSummary(check: GcodeCheck): string {
  const size = check.min && check.max
    ? check.max.map((m, i) => `${Math.round((m - check.min![i]) * 10) / 10}`).join(" × ") + " mm" : null;
  return [`${check.moves.toLocaleString()} ${check.moves === 1 ? "move" : "moves"}`, `about ${formatDuration(check.seconds)}`, size]
    .filter(Boolean).join(" · ");
}

/** "12.4 s", "3 min 20 s", "1 h 5 min". */
export function formatDuration(seconds: number): string {
  if (seconds < 10) return `${seconds.toFixed(1)} s`;
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}
