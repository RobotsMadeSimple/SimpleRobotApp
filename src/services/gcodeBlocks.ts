// G-code as blocks: one block per line of the file. The text stays the source of truth; a block is
// a line with a name for what it does, and editing one changes only the words it is about, so
// comments, line numbers and codes this app has no form for are kept.

export type GcodeLine = { id: string; text: string };

/** What earlier lines left switched on (G-code words stay in force until changed). */
export type GcodeState = Readonly<{ motion: 0 | 1 | 2 | 3 | null; absolute: boolean; inches: boolean }>;
export const START_STATE: GcodeState = { motion: null, absolute: true, inches: false };

export type GcodeKind =
  | "rapid" | "line" | "arc" | "home" | "feed" | "units" | "distance" | "plane" | "setup" | "zero" | "wait" | "pause" | "end" | "spindle" | "coolant" | "tool" | "comment" | "code";

type Word = { letter: string; value: string; start: number; end: number };
export type ParsedLine = { words: Word[]; comment: string; /** Characters that are neither. */ junk: boolean };

export function parseLine(text: string): ParsedLine {
  const words: Word[] = [], comments: string[] = [];
  let junk = false, i = 0;
  const word = /[A-Za-z]\s*[+-]?[\d.]*/y;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === "(") {
      const close = text.indexOf(")", i), end = close < 0 ? text.length : close;
      comments.push(text.slice(i + 1, end).trim());
      i = end + 1;
      continue;
    }
    if (ch === ";" || ch === "%") { comments.push(text.slice(i + 1).trim()); break; }
    word.lastIndex = i;
    const m = word.exec(text);
    if (!m) { junk = true; i++; continue; }
    const token = m[0].trimEnd();
    words.push({ letter: token[0].toUpperCase(), value: token.slice(1).trim(), start: i, end: i + token.length });
    i += m[0].length;
  }
  return { words, comment: comments.filter(Boolean).join(" "), junk };
}

const MOTION = [0, 1, 2, 3];
const AXES = ["X", "Y", "Z", "A", "C"];

export const wordOf = (p: ParsedLine, letter: string): string | undefined => p.words.find(w => w.letter === letter)?.value;
/** G or M numbers on the line, "01" read as 1. */
const codes = (p: ParsedLine, letter: "G" | "M"): number[] => p.words.filter(w => w.letter === letter && w.value !== "").map(w => Number(w.value));
export const hasCode = (p: ParsedLine, code: string): boolean => codes(p, code[0] as "G" | "M").includes(Number(code.slice(1)));

/** The state after this line. The same object when nothing changed. */
export function stateAfter(s: GcodeState, p: ParsedLine): GcodeState {
  let next = s;
  for (const g of codes(p, "G")) {
    if (MOTION.includes(g)) next = { ...next, motion: g as GcodeState["motion"] };
    else if (g === 80) next = { ...next, motion: null };
    else if (g === 90) next = { ...next, absolute: true };
    else if (g === 91) next = { ...next, absolute: false };
    else if (g === 20) next = { ...next, inches: true };
    else if (g === 21) next = { ...next, inches: false };
  }
  return next;
}

const MODES = [["units", [20, 21]], ["distance", [90, 91, 90.1, 91.1]], ["plane", [17, 18, 19]]] as const;
export type GcodeMode = (typeof MODES)[number][0] | "feed";

/** Which modes a line sets. Each stays in force until a later line changes it. */
export function modesOf(p: ParsedLine): GcodeMode[] {
  const g = codes(p, "G");
  const set: GcodeMode[] = MODES.filter(([, group]) => group.some(c => g.includes(c))).map(([mode]) => mode);
  return wordOf(p, "F") !== undefined ? [...set, "feed"] : set;
}

export function kindOf(p: ParsedLine, before: GcodeState): GcodeKind {
  if (p.junk) return "code";
  if (p.words.length === 0) return "comment";
  const g = codes(p, "G"), m = codes(p, "M");
  if (g.includes(4)) return "wait";
  if (g.includes(28)) return "home";
  if (g.includes(92) || g.includes(10)) return "zero";
  const motion = g.find(c => MOTION.includes(c)) ?? (p.words.some(w => AXES.includes(w.letter)) ? before.motion : null);
  if (motion != null) return motion === 0 ? "rapid" : motion === 1 ? "line" : "arc";
  if (m.includes(6)) return "tool";
  if (m.some(c => c >= 3 && c <= 5)) return "spindle";
  if (m.some(c => c >= 7 && c <= 9)) return "coolant";
  if (m.includes(0) || m.includes(1)) return "pause";
  if (m.includes(2) || m.includes(30)) return "end";
  if (m.length > 0) return "code";
  const modes = modesOf(p);
  if (modes.length > 0) return modes.length === 1 ? modes[0] : "setup";
  return g.length === 0 && wordOf(p, "S") !== undefined ? "spindle" : "code";
}

export type BlockText = {
  kind: GcodeKind; title: string; name: string; details: string[];
  /** The command itself, without its comment. Empty when `name` already is the whole line. */
  code: string;
};

const list = (parts: (string | false | undefined)[]) => parts.filter((x): x is string => !!x);
const unit = (s: GcodeState) => (s.inches ? "in" : "mm");

/** What a line's block says. */
export function describeLine(text: string, before: GcodeState): BlockText {
  const p = parseLine(text), kind = kindOf(p, before), s = stateAfter(before, p);
  const w = (l: string) => { const v = wordOf(p, l); return v === undefined || v === "" ? undefined : v; };
  const axes = list(["X", "Y", "Z", "A", "C"].map(a => w(a) !== undefined && `${a} ${w(a)}`)).join(", ");
  const feed = w("F") !== undefined && `feed ${w("F")} ${unit(s)}/min`;
  const settings = settingTexts(p);
  const speed = w("S") !== undefined && `speed ${w("S")}`;
  const spindle = hasCode(p, "M3") ? "spindle on" : hasCode(p, "M4") ? "spindle on, reversed" : hasCode(p, "M5") ? "spindle off" : undefined;
  const coolant = hasCode(p, "M9") ? "coolant or torch off" : hasCode(p, "M7") || hasCode(p, "M8") ? "coolant or torch on" : undefined;
  const extra = (...parts: (string | false | undefined)[]) => { const t = list(parts).join(" · "); return t ? [t] : []; };
  const out = (title: string, name: string, details: string[]): BlockText =>
    ({ kind, title, name, code: kind === "comment" ? "" : text.slice(p.words[0].start, p.words[p.words.length - 1].end), details: p.comment && kind !== "comment" ? [...details, p.comment] : details });

  switch (kind) {
    case "rapid": case "line": case "arc": {
      const centre = list(["I", "J", "K"].map(a => w(a) !== undefined && `${a} ${w(a)}`)).join(", ");
      const title = kind === "rapid" ? "Rapid Move" : kind === "line" ? "Straight Move"
        : `${!axes && centre ? "Full Circle" : "Arc"}, ${s.motion === 2 ? "Clockwise" : "Counter-clockwise"}`;
      // The command already says where to, so it is the block's main line instead of a second one.
      const move = out(axes && !s.absolute ? `${title}, Relative` : title, "", extra(!axes && !centre && "no position yet", kind === "arc" && (w("R") !== undefined ? `radius ${w("R")}` : centre && `centre ${centre}`), feed, ...settings, spindle, speed, coolant));
      return { ...move, name: move.code, code: "" };
    }
    case "wait":    return out("Wait", `${w("P") ?? w("X") ?? "?"} s`, []);
    case "home":    return out("Home", "Run the homing sequence", []);
    case "zero":    return out("Set Position", axes ? `This position is ${axes}` : "This position", []);
    case "feed":    return out(MODE_TITLES.feed, w("F") !== undefined ? `${w("F")} ${unit(s)}/min` : "No feed yet", extra(speed));
    case "units": case "distance": case "plane": case "setup": {
      const all = list([...settings, feed, speed]);
      const first = all[0] ?? "";
      return out(modesOf(p).map(m => MODE_TITLES[m]).join(", "), all.length ? [first === "mm" ? first : first[0].toUpperCase() + first.slice(1), ...all.slice(1)].join(", ") : "", []);
    }
    case "spindle": return out("Spindle or Laser", hasCode(p, "M5") ? "Off" : !hasCode(p, "M3") && !hasCode(p, "M4") ? "Set the speed" : `On${hasCode(p, "M4") ? ", reversed" : ""}`, extra(speed, coolant));
    case "coolant": return out("Coolant or Torch", hasCode(p, "M9") ? "Off" : "On", []);
    case "tool":    return out("Tool Change", w("T") !== undefined ? `Tool ${w("T")}` : "Ask for the tool", extra(spindle, speed, coolant));
    case "pause":   return out("Pause", "Wait for Continue", []);
    case "end":     return out("End", "End of the program", []);
    case "comment": return out("Comment", p.comment, []);
    default:        return { kind, title: "Code", name: text.trim(), code: "", details: [] };
  }
}

const MODE_TITLES: Record<GcodeMode, string> = { units: "Units", distance: "Positioning", plane: "Arc Plane", feed: "Feed Rate" };

function settingTexts(p: ParsedLine): string[] {
  return list([
    hasCode(p, "G21") && "mm", hasCode(p, "G20") && "inches",
    hasCode(p, "G90") && "absolute positions", hasCode(p, "G91") && "relative positions",
    hasCode(p, "G17") && "arcs in XY", hasCode(p, "G18") && "arcs in ZX", hasCode(p, "G19") && "arcs in YZ",
    hasCode(p, "G90.1") && "absolute arc centres", hasCode(p, "G91.1") && "arc centres from the start",
  ]);
}

// ── Editing one line ─────────────────────────────────────────────────────────

// Where a new word goes when the line has none of its letter.
const ORDER = "NGMTXYZACIJKRPLSF";
const rank = (letter: string) => { const i = ORDER.indexOf(letter); return i < 0 ? ORDER.length : i; };

function replaceWord(text: string, at: Word, next: string): string {
  if (next) return text.slice(0, at.start) + next + text.slice(at.end);
  const before = text.slice(0, at.start).trimEnd(), after = text.slice(at.end).trimStart();
  return before && after ? `${before} ${after}` : before + after;
}

function addWord(text: string, p: ParsedLine, next: string): string {
  const later = p.words.find(w => rank(w.letter) > rank(next[0]));
  if (later) return `${text.slice(0, later.start)}${next} ${text.slice(later.start)}`;
  const last = p.words[p.words.length - 1];
  if (last) return `${text.slice(0, last.end)} ${next}${text.slice(last.end)}`;
  return text.trim() ? `${next} ${text.trimStart()}` : next;
}

/** Sets one word ("X" to "12.5"); an empty value takes it off the line. */
export function setWord(text: string, letter: string, value: string): string {
  const p = parseLine(text), at = p.words.find(w => w.letter === letter);
  const next = value.trim() ? `${letter}${value.trim()}` : "";
  return at ? replaceWord(text, at, next) : next ? addWord(text, p, next) : text;
}

/** Puts one code of a group on the line in place of the others (["G20","G21"] → "G21"), or none. */
export function setCode(text: string, group: string[], code: string): string {
  const inGroup = (w: Word) => group.some(c => c[0] === w.letter && w.value !== "" && Number(w.value) === Number(c.slice(1)));
  let next = text, placed = false;
  for (;;) {
    const p = parseLine(next);
    const at = p.words.find(w => inGroup(w) && !(placed && `${w.letter}${w.value}` === code));
    if (!at) return placed || !code ? next : addWord(next, p, code);
    next = replaceWord(next, at, placed ? "" : code);
    placed = placed || !!code;
  }
}

// The words each kind's form has a field for.
const FORM: Partial<Record<GcodeKind, string>> = {
  rapid: "G0 X Y Z A C", line: "G1 X Y Z A C F", arc: "G2 G3 X Y Z A C F I J K R", wait: "G4 P X", zero: "G92 X Y Z", feed: "F",
  units: "G20 G21", distance: "G90 G91", plane: "G17 G18 G19", setup: "G17 G18 G19 G20 G21 G90 G91 F",
  spindle: "M3 M4 M5 S", coolant: "M7 M8 M9", tool: "M6 T",
};

/** The form shows everything on the line, so there is no need to show the line itself. */
export function formCovers(p: ParsedLine, kind: GcodeKind): boolean {
  if (kind === "comment") return true;
  const form = FORM[kind]?.split(" ");
  if (!form || p.junk || p.comment) return false;
  const words = p.words.filter(w => w.letter !== "N").map(w => (w.letter === "G" || w.letter === "M" ? w.letter + Number(w.value) : w.letter));
  return words.every(w => form.includes(w)) && new Set(words).size === words.length && !(words.includes("A") && words.includes("C"));
}

/** A comment line's words, keeping the way it was written: `; text` or `(text)`. */
export function setComment(text: string, comment: string): string {
  return text.trimStart().startsWith("(") ? `(${comment.replace(/[()]/g, "")})` : `; ${comment}`;
}

/** A line that was switched off: G-code behind a `;`. */
export function isDisabledLine(text: string): boolean {
  const t = text.trimStart();
  if (!t.startsWith(";")) return false;
  const p = parseLine(t.slice(1));
  return !p.junk && p.words.length > 0 && "GMXYZACFST".includes(p.words[0].letter) && p.words.every(w => /\d/.test(w.value));
}
export const toggleLine = (text: string): string => (isDisabledLine(text) ? text.replace(/^(\s*);\s?/, "$1") : `;${text}`);

// ── The file ─────────────────────────────────────────────────────────────────

let serial = 0;
export const newLine = (text: string): GcodeLine => ({ id: `g${(serial++).toString(36)}`, text });

export const textOf = (lines: GcodeLine[]): string => lines.map(l => l.text).join("\n");

/** Splits text into lines, keeping the ids of the unchanged ones before and after the edit. */
export function linesOf(text: string, prev: GcodeLine[] = []): GcodeLine[] {
  const next = text.split(/\r\n|\r|\n/);
  let head = 0, tail = 0;
  while (head < next.length && head < prev.length && next[head] === prev[head].text) head++;
  while (tail < next.length - head && tail < prev.length - head && next[next.length - 1 - tail] === prev[prev.length - 1 - tail].text) tail++;
  if (head === next.length && head === prev.length) return prev;
  return next.map((t, i) =>
    i < head ? prev[i] : i >= next.length - tail ? prev[prev.length - (next.length - i)] : newLine(t));
}

export type GcodeRow = { id: string; text: string; /** Line number in the file. */ number: number; before: GcodeState; disabled: boolean; /** Below an End, so it never runs. */ ended: boolean };

// Lines and rows are never changed in place, so what was worked out for one stays true. A long file
// then costs only its edited lines.
const parsed = new WeakMap<GcodeLine, ParsedLine>();
const rowFor = new WeakMap<GcodeLine, GcodeRow>();
const blockFor = new WeakMap<GcodeRow, BlockText>();

function remember<K extends object, V>(cache: WeakMap<K, V>, key: K, make: () => V): V {
  let v = cache.get(key);
  if (v === undefined) cache.set(key, v = make());
  return v;
}

/** The lines that show as blocks (blank and `%` lines do not), each with the state it starts in. */
export function rowsOf(lines: GcodeLine[]): GcodeRow[] {
  const rows: GcodeRow[] = [];
  let state = START_STATE, ended = false;
  lines.forEach((l, i) => {
    const t = l.text.trim();
    if (!t || t === "%") return;
    const p = remember(parsed, l, () => parseLine(l.text));
    let row = rowFor.get(l);
    if (!row || row.number !== i + 1 || row.ended !== ended
      || row.before.motion !== state.motion || row.before.absolute !== state.absolute || row.before.inches !== state.inches) {
      row = { id: l.id, text: l.text, number: i + 1, before: state, disabled: isDisabledLine(l.text), ended };
      rowFor.set(l, row);
    }
    rows.push(row);
    state = stateAfter(state, p);
    ended = ended || hasCode(p, "M2") || hasCode(p, "M30");
  });
  return rows;
}

/** What a row's block says; a switched-off line says what it would do. */
export const blockOf = (row: GcodeRow): BlockText =>
  remember(blockFor, row, () => describeLine(row.disabled ? toggleLine(row.text) : row.text, row.before));

/** Adds lines below the one with this id; null = above everything, undefined = after the last block. */
export function insertLines(lines: GcodeLine[], after: string | null | undefined, texts: string[]): GcodeLine[] {
  const added = texts.map(newLine);
  let at = 0;
  if (after) at = lines.findIndex(l => l.id === after) + 1;
  else if (after === undefined) { at = lines.length; while (at > 0 && !lines[at - 1].text.trim()) at--; }
  return [...lines.slice(0, at), ...added, ...lines.slice(at)];
}

/** Moves a line to directly below another (null = to the top). */
export function moveLine(lines: GcodeLine[], id: string, below: string | null): GcodeLine[] {
  const moved = lines.find(l => l.id === id);
  if (!moved || below === id) return lines;
  const rest = lines.filter(l => l.id !== id);
  const at = below ? rest.findIndex(l => l.id === below) + 1 : 0;
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
}
