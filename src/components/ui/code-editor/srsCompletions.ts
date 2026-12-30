// Autocomplete for the SRS text editor (controller docs/program-language.md §7.2).
//
// Pure TS (types only from the app) so it runs inside the native WebView bundle as well as on
// web: the app pushes one `SrsCompletionData` snapshot (built from the step catalog, the robot's
// points/tools/routines/… and the expression symbols) to the editor, and the editor answers
// completions locally on every keystroke without a round trip.
//
//   line start       → step keywords and flow forms. They insert only real text (the keyword, a block's
//                      `end`), never placeholder words: the caret lands where a value goes and what
//                      fits there is suggested next
//   after `$`        → variables, properties and IO (the expression completer, completions.ts)
//   bare word in an expression → functions
//   MoveL / via=     → point names (+ here, grid, stack)
//   call / goto / SetTool / SetLocal / RunVision / StartBackground / device= / camera= → those names
//                    (a name with spaces completes as its underscore form, `Pick_1`, the real
//                    name in the detail — or quoted when that form is ambiguous or a keyword)
//   after `,`        → the step's remaining named args, unit in the detail; the axes left first
//                      when the position is written out (`MoveL x=100, `, `offset=(x=1, `)
//   after `arg=`     → the arg's enum options, or on/off

import { type ExpressionSymbols, isPointVariable, type ProgramVariable, type StepCatalog, variableList } from "@/src/models/robotModels";
import { completionsAt } from "@/src/components/ui/builder/expressions/completions";
import { stripComment } from "./srsTokens";

export type SrsArgSpec = {
  arg: string;
  label: string;
  kind: string;
  unit?: string;
  options?: string[];
  help?: string;
  required: boolean;
  /** Variables it takes (varWrite / listVar). */
  varKinds?: string[];
};

export type SrsStepSpec = {
  type: string;
  keyword: string;
  aliases: string[];
  label: string;
  description: string;
  syntax: string;
  body: string | null;
  /** Positional slots in order (kind per slot) — the first decides the name completer. */
  positional: { label: string; kind: string; varKinds?: string[] }[];
  args: SrsArgSpec[];
};

export type SrsNames = {
  points: string[]; tools: string[]; locals: string[]; routines: string[]; grids: string[]; stacks: string[];
  background: string[]; vision: string[]; devices: string[]; cameras: string[]; conveyors: string[]; errorCodes: string[];
  /** Pins and axes as programs write them: `$io.Arduino_Nano.Load_Cell`, `$aux.Feeder.Lift`. */
  loadCells: string[]; axes: string[]; outputs: string[];
};

export type SrsCompletionData = {
  steps: SrsStepSpec[];
  names: SrsNames;
  symbols: ExpressionSymbols | null;
  localVariables: ProgramVariable[];
};

export type SrsCompletionKind = "keyword" | "flow" | "decl" | "arg" | "name" | "value" | "variable" | "property" | "io" | "function";

export type SrsCompletion = {
  label: string;
  kind: SrsCompletionKind;
  /** Plain text that replaces the typed prefix. */
  insert: string;
  /** CodeMirror snippet template (`${}` = where the caret stops), used instead of `insert` when present. */
  snippet?: string;
  /** A value goes right after it: suggest what fits as soon as it is in. */
  then?: boolean;
  detail?: string;
  info?: string;
};

export const EMPTY_NAMES: SrsNames = {
  points: [], tools: [], locals: [], routines: [], grids: [], stacks: [],
  background: [], vision: [], devices: [], cameras: [], conveyors: [], errorCodes: [], loadCells: [], axes: [], outputs: [],
};

/** Flow and declaration forms (`\t` = one indent level). `syntax` is what the help line shows. */
const FLOW_SNIPPETS: { label: string; snippet: string; detail: string; kind: SrsCompletionKind; syntax?: string }[] = [
  { label: "if", snippet: "if ${}\n\t${}\nend", detail: "if … end", kind: "flow", syntax: "if <condition> … end" },
  { label: "if … else", snippet: "if ${}\n\t${}\nelse\n\t${}\nend", detail: "if … else … end", kind: "flow" },
  { label: "elif", snippet: "elif ${}", detail: "another branch", kind: "flow", syntax: "elif <condition>" },
  { label: "else", snippet: "else", detail: "the other branch", kind: "flow" },
  { label: "end", snippet: "end", detail: "close a block", kind: "flow" },
  { label: "repeat", snippet: "repeat ${}\n\t${}\nend", detail: "count loop", kind: "flow", syntax: "repeat <count> [as $i] … end" },
  { label: "repeat forever", snippet: "repeat forever\n\t${}\nend", detail: "endless loop", kind: "flow" },
  { label: "while", snippet: "while ${}\n\t${}\nend", detail: "loop while true", kind: "flow", syntax: "while <condition> … end" },
  { label: "for", snippet: "for $${} in $${}\n\t${}\nend", detail: "for each list item", kind: "flow", syntax: "for $item[, $i] in $list … end" },
  { label: "switch", snippet: "switch ${}\ncase ${}\n\t${}\nend", detail: "switch … case … end", kind: "flow", syntax: "switch <expr> case <value> … [default …] end" },
  { label: "case", snippet: "case ${}", detail: "switch branch", kind: "flow", syntax: "case <value>[, <value>]" },
  { label: "default", snippet: "default", detail: "switch fallback", kind: "flow" },
  { label: "try", snippet: "try\n\t${}\ncatch\n\t${}\nend", detail: "try … catch … end", kind: "flow", syntax: "try … catch [$message] … end" },
  { label: "catch", snippet: "catch", detail: "error handler", kind: "flow", syntax: "catch [$message]" },
  { label: "break", snippet: "break", detail: "leave the loop", kind: "flow" },
  { label: "continue", snippet: "continue", detail: "next iteration", kind: "flow" },
  { label: "return", snippet: "return", detail: "leave the routine", kind: "flow" },
  { label: "exit", snippet: "exit", detail: "end the program", kind: "flow", syntax: "exit [\"<message>\"]" },
  { label: "raise", snippet: "raise \"${}\"", detail: "raise an error", kind: "flow", syntax: "raise \"<message>\"[, code=<name>]" },
  { label: "label", snippet: "label ${}", detail: "jump target", kind: "flow", syntax: "label <name>" },
  { label: "goto", snippet: "goto ${}", detail: "jump to a label", kind: "flow", syntax: "goto <label>" },
  { label: "call", snippet: "call ${}", detail: "run a routine", kind: "flow", syntax: "call <routine>" },
  { label: "pause", snippet: "pause", detail: "pause the program", kind: "flow" },
  { label: "status", snippet: "status \"${}\"", detail: "show a status line", kind: "flow", syntax: "status [info|warning|error] \"<message>\"" },
  { label: "prompt", snippet: "prompt \"${}\"", detail: "ask the operator", kind: "flow", syntax: "prompt \"<message>\"[, buttons=[…]][, result=$v]" },
  { label: "stopwatch", snippet: "stopwatch ${}", detail: "start | stop | reset", kind: "flow", syntax: "stopwatch start|stop|reset $<name>" },
  { label: "plugin", snippet: "plugin ${}\nend", detail: "run a plugin step", kind: "flow", syntax: "plugin <id>.<step> … end" },
  { label: "var", snippet: "var $${}", detail: "declare a variable", kind: "decl", syntax: "var $<name> = <value> | var $<name>: point|list[number]|…" },
  { label: "computed", snippet: "computed $${} = ${}", detail: "a named formula", kind: "decl", syntax: "computed $<name> = <expression>" },
  { label: "param", snippet: "param in $${}", detail: "routine parameter", kind: "decl", syntax: "param in|out|inout $<name> = <value>" },
];

/** What a variable can hold. */
const VAR_TYPES: [string, string][] = [
  ["number", "a number"], ["bool", "on or off"], ["string", "text"], ["point", "a position"],
  ["list[number]", "a list of numbers"], ["list[point]", "a list of positions"], ["list[bool]", "a list of on / off"], ["list[record]", "a list of objects"],
  ["image", "a picture"], ["stopwatch", "a timer"],
];

const DECL_WORDS = ["global", "persistent", "input", "monitor"];

/** What a catalog step inserts: its keyword, the caret at its first value, and the args it cannot do without. */
export function stepSnippet(s: SrsStepSpec): string {
  const first = s.positional[0]?.kind;
  const required = s.args.filter(a => a.required).map(a => `${a.arg}=\${}`);
  let value = "";
  // File names and messages are written in quotes, variables with their $.
  if (first === "text" || first === "template") value = "\"${}\"";
  else if (first === "varWrite" || first === "listVar") value = "$${}";
  else if (first || (s.args.length && !required.length)) value = "${}";
  const rest = [...(value ? [value] : []), ...required].join(", ");
  return s.keyword + (rest ? " " + rest : "") + (s.body === "mapping" ? "\n\t${}\nend" : "");
}

/** What the step picker inserts for a step type: the same as choosing its keyword from the suggestions. */
export function stepTemplate(type: string, data: SrsCompletionData): string | null {
  if (type === "SetVariable" || type === "ListOp") return "$${}";
  if (type === "Note") return "# ${}";
  const spec = data.steps.find(s => s.type === type);
  if (!spec) return null;
  return FLOW_SNIPPETS.find(f => f.label === spec.keyword)?.snippet ?? stepSnippet(spec);
}

/** The caret stops on the first line of the template, with a value to choose. */
export const asksForValue = (template: string) => /\$\{\}/.test(template.split("\n")[0]);

/** The words a step's first value is one of, from its syntax: `GripperAction open|close|to <mm>` → open, close, to. */
function firstWords(s: SrsStepSpec): string[] {
  const m = /^\S+\s+<?([\w+-]+(?:\|[\w+-]+)+)/.exec(s.syntax);
  return m ? m[1].split("|") : [];
}

/** The load cells or axes a step acts on, written in place of `device=` and `pin=` / `axis=`. */
function partNames(step: SrsStepSpec | undefined, names: SrsNames): string[] {
  if (!step || step.type === "StartRecording" || step.type === "StopRecording" || !step.args.some(a => a.arg === "device")) return [];
  return step.args.some(a => a.arg === "pin") ? names.loadCells : step.args.some(a => a.arg === "axis") ? names.axes : [];
}
const partItems = (list: string[], lead = ""): SrsCompletion[] =>
  list.map(p => ({ label: p, kind: "io" as const, insert: lead + p, detail: p.startsWith("$aux.") ? "axis" : p.startsWith("$io.") ? "device pin" : "output" }));

/** The program's variables a slot can be given, by the catalog's varKinds. */
function variableItems(data: SrsCompletionData | null, kinds: string[] | undefined): SrsCompletion[] {
  const fits = (v: ProgramVariable) => !kinds?.length || kinds.some(k => {
    const list = variableList(v), point = isPointVariable(v);
    if (k === "point") return point;
    if (k.startsWith("list")) return !!list && !point && (k === "list" || k === `list:${list.elementType}`);
    if (list) return false;
    if (k === "boolean") return !!v.isBoolean;
    if (k === "string") return !!v.isString;
    if (k === "image") return !!v.isImage;
    if (k === "stopwatch") return !!v.isStopwatch;
    return !v.isBoolean && !v.isString && !v.isImage && !v.isStopwatch;
  });
  return (data?.localVariables ?? []).filter(v => !v.isComputed && fits(v))
    .map(v => ({ label: `$${v.name}`, kind: "variable" as const, insert: `$${v.name}`, detail: v.description || undefined }));
}

/** One snapshot of what the editor can complete, from the catalog + robot names + symbols. */
export function buildSrsCompletionData(
  catalog: StepCatalog | null,
  names: Partial<SrsNames>,
  symbols: ExpressionSymbols | null,
  localVariables: ProgramVariable[],
): SrsCompletionData {
  const steps: SrsStepSpec[] = (catalog?.steps ?? [])
    .filter(s => /^[A-Za-z_]\w*$/.test(s.keyword))
    .map(s => {
      const visible = s.fields.filter(f => !f.hidden);
      const positional = visible
        .filter(f => f.position !== null && f.position !== undefined && !f.arg)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
        .map(f => ({ label: f.label, kind: String(f.kind), varKinds: f.varKinds ?? undefined }));
      const args = visible.filter(f => !!f.arg).map<SrsArgSpec>(f => ({
        arg: f.arg, label: f.label, kind: String(f.kind), unit: f.unit, help: f.help, varKinds: f.varKinds ?? undefined,
        // One that only applies to some of the step's forms is not needed in every one.
        required: f.required && !f.showIf,
        options: f.options?.map(o => (typeof o === "string" ? o : String((o as any).value))),
      }));
      return {
        type: s.type, keyword: s.keyword, aliases: s.aliases ?? [], label: s.label, description: s.description,
        syntax: s.syntax, body: s.body ?? null, positional, args,
      };
    });
  return {
    steps,
    names: { ...EMPTY_NAMES, ...names, errorCodes: names.errorCodes ?? catalog?.errorCodes.map(e => e.code) ?? [] },
    symbols,
    localVariables,
  };
}

/** The catalog entry whose keyword or alias is `word` (case-insensitive). */
export function findStepByKeyword(data: SrsCompletionData | null, word: string): SrsStepSpec | undefined {
  if (!data || !word) return undefined;
  const w = word.toLowerCase();
  return data.steps.find(s => s.keyword.toLowerCase() === w || s.aliases.some(a => a.toLowerCase() === w));
}

/** Where the robot is, in place of a value. */
const HERE_WORDS: SrsCompletion[] = [
  { label: "here", kind: "flow", insert: "here", detail: "the robot's position" },
  { label: "lastTarget", kind: "flow", insert: "lastTarget", detail: "the last commanded position" },
  { label: "hereJoints", kind: "flow", insert: "hereJoints", detail: "the joint values" },
];
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Value words the controller never prints bare as a name (SrsText.Reserved). */
const RESERVED = new Set([
  "on", "off", "true", "false", "here", "lastTarget", "hereJoints", "grid", "stack", "point", "and", "or", "not", "forever",
  "as", "in", "out", "to", "toggle", "list", "image", "send", "receive", "end", "_",
]);

/** Statement, clause and declaration words (SrsParser.IsKeyword, minus the catalog's own). */
const STATEMENT_WORDS = [
  "if", "while", "repeat", "for", "switch", "try", "break", "continue", "return", "exit", "raise", "label", "goto",
  "call", "pause", "status", "stopwatch", "prompt", "plugin", "unknown", "end", "elif", "else", "case", "default",
  "catch", "var", "computed", "param", "global", "persistent", "input", "monitor", "SetVariable", "ListOp", "Note",
];

/** Every word an underscore-form name must not be (lower-case): reserved + statement words + the catalog's keywords. */
export function srsKeywordSet(steps: SrsStepSpec[] = []): Set<string> {
  const out = new Set<string>(RESERVED);
  for (const w of STATEMENT_WORDS) out.add(w.toLowerCase());
  for (const s of steps) {
    out.add(s.type.toLowerCase());
    out.add(s.keyword.toLowerCase());
    for (const a of s.aliases) out.add(a.toLowerCase());
  }
  return out;
}

/**
 * A name's underscore form (controller SrsNameMatch.Underscore): each run of characters an
 * identifier cannot hold becomes one `_` — "Pick 1" → `Pick_1`, "Bin - left" → `Bin_left`.
 */
export function srsUnderscore(name: string): string {
  return name.replace(/[^A-Za-z0-9_]+/g, "_");
}

/**
 * What `text` resolves to among `names`, as the controller resolves a name written in the text:
 * an exact name, then case-insensitive, then the underscore form (case-sensitive first). An
 * underscore form that fits several names is ambiguous (null + ambiguous).
 */
export function srsResolveName(names: string[], text: string): { name: string | null; ambiguous: boolean } {
  if (!text) return { name: null, ambiguous: false };
  const exact = names.find(n => n === text);
  if (exact !== undefined) return { name: exact, ambiguous: false };
  const lower = text.toLowerCase();
  const ci = names.find(n => n.toLowerCase() === lower);
  if (ci !== undefined) return { name: ci, ambiguous: false };
  const u = srsUnderscore(text);
  for (const fold of [false, true]) {
    const want = fold ? u.toLowerCase() : u;
    const hits = [...new Set(names.filter(n => n && (fold ? srsUnderscore(n).toLowerCase() : srsUnderscore(n)) === want))];
    if (hits.length === 1) return { name: hits[0], ambiguous: false };
    if (hits.length > 1) return { name: null, ambiguous: true };
  }
  return { name: null, ambiguous: false };
}

/**
 * How the text writes `name` (one of `names`), as the controller's printer does: bare when it
 * is an identifier (and not a reserved word), else its underscore form when that is an
 * identifier, is no keyword and resolves back to this same name, else quoted.
 */
export function srsNameText(name: string, names: string[] = [name], keywords: Set<string> = srsKeywordSet()): string {
  if (IDENT.test(name) && !RESERVED.has(name.toLowerCase())) return name;
  const u = srsUnderscore(name);
  if (u !== name && IDENT.test(u) && !keywords.has(u.toLowerCase()) && srsResolveName(names, u).name === name) return u;
  return JSON.stringify(name);
}

/** A name as SRS writes it on its own (no other names to clash with): bare, underscore form or quoted. */
export function srsName(name: string): string {
  return srsNameText(name);
}

/**
 * Completion items for a list of names: the label and insert are how the text writes each
 * name; when that is the underscore form, the detail shows the real name (`point "Pick 1"`).
 */
export function srsNameItems(list: string[], detail: string, keywords: Set<string> = srsKeywordSet()): SrsCompletion[] {
  return list.map(n => {
    const text = srsNameText(n, list, keywords);
    const underscored = text !== n && !text.startsWith("\"");
    return {
      label: underscored ? text : n,
      kind: "name" as const,
      insert: text,
      detail: underscored ? `${detail} ${JSON.stringify(n)}` : detail,
    };
  });
}

const NAME_KIND_LIST: Record<string, keyof SrsNames> = {
  target: "points", pointRef: "points", toolRef: "tools", localRef: "locals", routineRef: "routines",
  visionRef: "vision", programRef: "background", deviceRef: "devices", cameraRef: "cameras", conveyorRef: "conveyors",
};

const MAX = 40;

/** The axes of a position, most used first. */
const AXES: { axis: string; detail: string; info?: string }[] = [
  { axis: "x", detail: "X (mm)" },
  { axis: "y", detail: "Y (mm)" },
  { axis: "z", detail: "Z (mm)" },
  { axis: "rz", detail: "RZ (°)", info: "Rotation about Z." },
  { axis: "rx", detail: "RX (°)", info: "Tilt about X. A 4-axis robot ignores it." },
  { axis: "ry", detail: "RY (°)", info: "Tilt about Y. A 4-axis robot ignores it." },
];

/** The axes not in `written` yet, as `x=`. */
function axisItems(written: string, lead = ""): SrsCompletion[] {
  const used = argNames(written);
  return AXES.filter(a => !used.has(a.axis)).map(a => ({ label: a.axis, kind: "arg", insert: `${lead}${a.axis}=`, detail: a.detail, info: a.info }));
}

/** The axes as the start of a position in parentheses: `(x=|)`. */
const axisGroupItems = (): SrsCompletion[] => axisItems("").map(i => ({ ...i, insert: `(${i.label}=)`, snippet: `(${i.label}=\${})` }));

/** Names given a value in `text`, outside any parentheses. */
function argNames(text: string): Set<string> {
  let flat = text.replace(/"(?:[^"\\]|\\.)*"/g, "_");
  for (let prev = ""; prev !== flat;) { prev = flat; flat = flat.replace(/\([^()]*\)/g, "_"); }
  return new Set([...flat.matchAll(/([A-Za-z_]\w*)\s*=(?!=)/g)].flatMap(m => [m[1], m[1].toLowerCase()]));
}

/** Where the innermost parenthesis still open at the end of `text` is, or -1. */
function openParen(text: string): number {
  const open: number[] = [];
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (c === "\\") i++; else if (c === "\"") inStr = false; }
    else if (c === "\"") inStr = true;
    else if (c === "(") open.push(i);
    else if (c === ")") open.pop();
  }
  return open.length ? open[open.length - 1] : -1;
}

/** Does the parenthesis opened after `before`, holding `inside`, hold the axes of a position? */
function isPosition(before: string, inside: string, step: SrsStepSpec | undefined, data: SrsCompletionData | null): boolean {
  if (/^\s*(?:r?[xyz])\s*=(?!=)/i.test(inside)) return true;
  const arg = /([A-Za-z_]\w*)\s*=\s*$/.exec(before)?.[1];
  const kind = arg && step?.args.find(a => a.arg === arg)?.kind;
  if (kind === "axes6" || kind === "target") return true;
  if (step?.positional[0]?.kind === "target" && /^\s*\w+\s+$/.test(before)) return true;
  if (/:\s*point\s*=\s*$/i.test(before) || /:\s*list(?:\s+|\s*\[\s*)point\s*\]?\s*=\s*[[(](?:.*,)?\s*$/i.test(before)) return true;
  const set = /^\s*\$(\w+)\s*=\s*$/.exec(before)?.[1];
  return !!set && !!data?.localVariables.some(v => v.name === set && isPointVariable(v));
}

/** A step's settings, as `name=`. */
function argItems(args: SrsArgSpec[], lead = ""): SrsCompletion[] {
  return args.map(a => ({
    label: a.arg, kind: "arg", insert: `${lead}${a.arg}=`, then: true,
    detail: a.unit ? `${a.label} (${a.unit})` : a.label, info: a.help,
  }));
}

/** Is `col` inside a string or a comment on this line? (templates count as code) */
function inStringOrComment(line: string, col: number): "string" | "comment" | "template" | null {
  let inStr = false, tpl = 0;
  for (let i = 0; i < col; i++) {
    const c = line[i];
    if (inStr) {
      if (tpl > 0) { if (c === "{") tpl++; else if (c === "}") tpl--; else if (c === "\"") { inStr = false; tpl = 0; } }
      else if (c === "\\") i++;
      else if (c === "{") tpl = 1;
      else if (c === "\"") inStr = false;
    } else if (c === "\"") inStr = true;
    else if (c === "#") return "comment";
  }
  return inStr ? (tpl > 0 ? "template" : "string") : null;
}

/** Labels declared in the text (`label NAME`), for `goto`. */
function labelsIn(fullText: string): string[] {
  const out = new Set<string>();
  for (const m of fullText.matchAll(/^\s*label\s+("(?:[^"\\]|\\.)*"|[A-Za-z_]\w*)/gim)) {
    out.add(m[1].startsWith("\"") ? JSON.parse(m[1]) : m[1]);
  }
  return [...out];
}

function filterPrefix<T extends { label: string }>(items: T[], prefix: string): T[] {
  const p = prefix.toLowerCase();
  const starts = items.filter(i => i.label.toLowerCase().startsWith(p));
  const contains = p ? items.filter(i => !i.label.toLowerCase().startsWith(p) && i.label.toLowerCase().includes(p)) : [];
  return [...starts, ...contains].slice(0, MAX);
}

let keywordCache: { steps: SrsStepSpec[] | null; set: Set<string> } = { steps: null, set: srsKeywordSet() };

/** The keyword set for a completion snapshot (rebuilt only when the catalog changes). */
function keywordsOf(data: SrsCompletionData | null): Set<string> {
  const steps = data?.steps ?? null;
  if (keywordCache.steps !== steps) keywordCache = { steps, set: srsKeywordSet(steps ?? []) };
  return keywordCache.set;
}

/**
 * Completions at `col` (0-based) in `line`. `fullText` (optional) is the whole document, used
 * for labels. Returns the replaced range [from, to) in line columns and the items.
 */
export function srsCompletionsAt(
  line: string,
  col: number,
  data: SrsCompletionData | null,
  fullText = "",
  opts: { explicit?: boolean } = {},
): { from: number; to: number; items: SrsCompletion[] } | null {
  const ctx = inStringOrComment(line, col);
  if (ctx === "comment" || ctx === "string") return null;
  const before = line.slice(0, col);
  // The word being typed and where it starts (quotes allowed for names with spaces).
  const wordMatch = /("?[\w.]*)$/.exec(before)!;
  let from = col - wordMatch[1].length;
  const prefix = wordMatch[1].replace(/^"/, "");
  let to = col;
  while (to < line.length && /[\w]/.test(line[to])) to++;

  // ── $variables, properties, IO; functions inside expressions ──
  const sigil = ctx !== "template" && /\$\w*$/.exec(before);
  if (sigil) {
    // The variable a statement writes to: only the ones it can take.
    const at = before.slice(0, sigil.index);
    if (!at.trim()) {
      const own = variableItems(data, undefined).filter(i => i.label.toLowerCase().startsWith(sigil[0].toLowerCase()) && i.label !== sigil[0]);
      if (own.length) return { from: sigil.index, to, items: own };
    }
    const spec = findStepByKeyword(data, /^\s*([A-Za-z_]\w*)/.exec(at)?.[1] ?? "");
    const arg = /([A-Za-z_]\w*)\s*=\s*$/.exec(at)?.[1];
    const slot = !spec ? undefined : arg ? spec.args.find(a => a.arg === arg)
      : /^\s*\w+\s+$/.test(at) ? spec.positional[0] : /^\s*\w+\s+\w+\s+$/.test(at) ? spec.positional[1] : undefined;
    // The pin or axis the step acts on.
    const parts = spec?.type === "SetOutput" && /^\s*\w+\s+$/.test(at) ? data?.names.outputs ?? []
      : /,\s*$/.test(at) || (/^\s*\w+\s+$/.test(at) && !spec?.positional.length) ? partNames(spec, data?.names ?? EMPTY_NAMES) : [];
    if (parts.length) {
      const typed = sigil[0].slice(1).toLowerCase();
      const items = partItems(parts).filter(i => i.label.toLowerCase().includes(typed));
      if (items.length) return { from: sigil.index, to, items };
    }
    if (slot && (slot.kind === "varWrite" || slot.kind === "listVar")) {
      const items = variableItems(data, slot.varKinds).filter(i => i.label.toLowerCase().startsWith(sigil[0].toLowerCase()) && i.label !== sigil[0]);
      if (items.length) return { from: sigil.index, to, items };
    }
  }
  if (/\$[\w.]*$/.test(before) || ctx === "template") {
    const r = completionsAt(before, before.length, data?.symbols ?? null, data?.localVariables ?? []);
    if (r) {
      return {
        from: r.start, to,
        items: r.items.map(i => ({ label: i.label, kind: i.kind === "variable" ? "variable" : i.kind === "io" ? "io" : i.kind === "function" ? "function" : "property", insert: i.insert, detail: i.detail })),
      };
    }
    if (/\$[\w.]*$/.test(before)) return null;
  }

  const head = before.slice(0, from);
  const trimmedHead = head.trim();

  // ── $p = …, $pts.append(…): the robot's position ──
  if (/^\s*\$\w+(?:\[[^\]]*\])?\s*=\s*$/.test(head) || /^\s*\$\w+\.(?:append\(|insert\([^,]*,)\s*$/i.test(head)) {
    const here = filterPrefix(HERE_WORDS, prefix);
    if (here.length && prefix) return { from, to, items: here };
  }

  // ── Statement position: keywords and flow forms ──
  if (trimmedHead === "") {
    if (!prefix && !opts.explicit) return null;
    const items: SrsCompletion[] = [];
    // Changing the word of a line that is already written: just the word, and a space if there is none.
    const after = line.slice(to);
    const form = (keyword: string, template: string): Pick<SrsCompletion, "insert" | "snippet" | "then"> =>
      stripComment(after).trim() ? { insert: keyword + (/^\s/.test(after) ? "" : " ") } : { insert: keyword, snippet: template, then: asksForValue(template) };
    // Flow forms (if, repeat, call …) are lower-case catalog keywords with their own snippets below.
    for (const s of data?.steps ?? []) {
      if (!/^[A-Z]/.test(s.keyword)) continue;
      items.push({ label: s.keyword, kind: "keyword", ...form(s.keyword, stepSnippet(s)), detail: s.label, info: s.syntax + (s.description ? "\n" + s.description : "") });
    }
    for (const f of FLOW_SNIPPETS) items.push({ label: f.label, kind: f.kind, ...form(f.label.split(" …")[0], f.snippet), detail: f.detail });
    for (const d of DECL_WORDS) items.push({ label: d, kind: "decl", insert: d + " ", detail: "modifier" });
    for (const a of ["@name", "@off", "@with"]) items.push({ label: a, kind: "decl", insert: a === "@name" ? "@name \"\"" : a, detail: "attribute" });
    return { from, to, items: filterPrefix(items, prefix) };
  }

  // ── var $name: the type ──
  if (/^\s*(?:(?:global|persistent|input|monitor)\s+)*(?:var|param\s+(?:in|out|inout))\s+(?:\$?\w+|"[^"]*")\s*:\s*$/i.test(head))
    return { from, to, items: filterPrefix(VAR_TYPES.map(([label, detail]) => ({ label, kind: "decl" as const, insert: head.endsWith(":") ? " " + label : label, detail })), prefix) };
  if (/:\s*list\s*\[\s*$/i.test(head))
    return { from, to, items: filterPrefix(["number", "bool", "point", "record"].map(w => ({ label: w, kind: "decl" as const, insert: line[to] === "]" ? w : w + "]" })), prefix) };

  const code = stripComment(before);
  const stmt = /^\s*([A-Za-z_]\w*)/.exec(code)?.[1] ?? "";
  const lstmt = stmt.toLowerCase();
  const step = findStepByKeyword(data, stmt);
  const names = data?.names ?? EMPTY_NAMES;
  const kw = keywordsOf(data);
  /** What a step can still be given: the pin or axis it acts on, then its settings. */
  const settings = (s: SrsStepSpec, written: string, space: string): SrsCompletion[] => {
    const used = argNames(written), parts = partNames(s, names);
    const named = /\$(?:io|aux)\.\w+\.\w+\s*(?:,|$)/i.test(written) || used.has("device");
    const byPart = parts.length > 0 && !used.has("device");
    return [...(byPart && !named ? partItems(parts, space) : []),
      ...argItems(s.args.filter(a => !used.has(a.arg) && !(byPart && (a.arg === "device" || a.arg === "pin" || a.arg === "axis"))), space)];
  };

  // ── Inside (x=…, y=…): the axes left ──
  const paren = openParen(head);
  const lead = head.endsWith(",") ? " " : "";
  if (paren >= 0 && /[(,]\s*$/.test(head)) {
    const inside = head.slice(paren + 1);
    if (isPosition(head.slice(0, paren), inside, step, data)) return { from, to, items: filterPrefix(axisItems(inside, lead), prefix) };
  }

  // ── After `arg=` : the arg's values ──
  const argEq = /(?:^|[\s,(])([A-Za-z_]\w*)\s*=\s*$/.exec(head);
  if (argEq && !/[=!<>]=\s*$/.test(head)) {
    const argName = argEq[1];
    if (argName === "via" || argName === "local" || argName === "device" || argName === "camera") {
      const list = argName === "via" ? names.points : argName === "local" ? names.locals : argName === "device" ? names.devices : names.cameras;
      return { from, to, items: filterPrefix(srsNameItems(list, argName, kw), prefix) };
    }
    const a = step?.args.find(x => x.arg === argName);
    if (a?.kind === "axes6") return { from, to, items: filterPrefix(axisGroupItems(), prefix) };
    if (a?.options?.length) {
      return { from, to, items: filterPrefix(a.options.map(o => ({ label: o, kind: "value" as const, insert: o, detail: a.label })), prefix) };
    }
    if (a?.kind === "bool") {
      return { from, to, items: filterPrefix(["on", "off"].map(o => ({ label: o, kind: "value" as const, insert: o, detail: a.label })), prefix) };
    }
    if (a?.kind === "varWrite" || a?.kind === "listVar") return { from, to, items: filterPrefix(variableItems(data, a.varKinds), prefix) };
    if (a && NAME_KIND_LIST[a.kind]) return { from, to, items: filterPrefix(srsNameItems(names[NAME_KIND_LIST[a.kind]], a.label, kw), prefix) };
    return null;
  }

  // ── grid / stack names, on to the cell: `Tray[|]` ──
  const cells = (word: "grid" | "stack", first = "") => srsNameItems(word === "grid" ? names.grids : names.stacks, word, kw).map(i =>
    step?.positional[0]?.kind !== "target" || line[to] === "[" ? { ...i, label: first + i.label, insert: first + i.insert }
      : { ...i, label: first + i.label, insert: `${first}${i.insert}[]`, snippet: `${first}${i.insert}[\${}]` });
  if (/\bgrid\s+$/i.test(head)) return { from, to, items: filterPrefix(cells("grid"), prefix) };
  if (/\bstack\s+$/i.test(head)) return { from, to, items: filterPrefix(cells("stack"), prefix) };

  // ── Flow words with a name ──
  const firstArg = new RegExp(`^\\s*${stmt}\\s+$`, "i").test(head);
  if (firstArg) {
    if (lstmt === "call") return { from, to, items: filterPrefix(srsNameItems(names.routines, "routine", kw), prefix) };
    if (lstmt === "goto") return { from, to, items: filterPrefix(srsNameItems(labelsIn(fullText), "label", kw), prefix) };
    if (lstmt === "stopwatch") return { from, to, items: filterPrefix(["start", "stop", "reset"].map(w => ({ label: w, kind: "value" as const, insert: w + " ", then: true })), prefix) };
    if (lstmt === "status") return { from, to, items: filterPrefix(["info", "warning", "error"].map(w => ({ label: w, kind: "value" as const, insert: w + " " })), prefix) };
    if (step) {
      const p0 = step.positional[0];
      if (p0?.kind === "target") {
        // A Jump's z= is its lift height, so there the position goes in parentheses.
        const axes = step.args.some(a => a.arg === "z") ? axisGroupItems() : axisItems("");
        const items: SrsCompletion[] = [
          ...srsNameItems(names.points, "point", kw),
          { label: "here", kind: "flow", insert: "here", detail: "current position" },
          ...(prefix ? axes : [{ ...axes[0], detail: "type a position" }]),
          // The word leads to the list of them; one can also be found by typing its own name.
          ...(names.grids.length ? [{ label: "grid", kind: "flow" as const, insert: "grid ", detail: "a grid cell", then: true }] : []),
          ...(names.stacks.length ? [{ label: "stack", kind: "flow" as const, insert: "stack ", detail: "a stack slot", then: true }] : []),
          ...(prefix && !"grid".startsWith(prefix.toLowerCase()) ? cells("grid", "grid ") : []),
          ...(prefix && !"stack".startsWith(prefix.toLowerCase()) ? cells("stack", "stack ") : []),
        ];
        return { from, to, items: filterPrefix(items, prefix) };
      }
      if (p0 && NAME_KIND_LIST[p0.kind]) return { from, to, items: filterPrefix(srsNameItems(names[NAME_KIND_LIST[p0.kind]], p0.label, kw), prefix) };
      if (lstmt === "setjointposition") return { from, to, items: filterPrefix(["J1", "J2", "J3", "J4"].map(w => ({ label: w, kind: "value" as const, insert: w + ", " })), prefix) };
      if (lstmt === "wait") {
        const until = filterPrefix([{ label: "until", kind: "flow" as const, insert: "until ", detail: "a condition", then: true }], prefix);
        if (until.length) return { from, to, items: until };
      }
      if (lstmt === "setoutput") {
        const words = [...names.outputs.map(p => ({ ...partItems([p])[0], insert: p + " ", then: true })),
          ...["stb", "relay"].map(w => ({ label: w, kind: "value" as const, insert: w + " ", then: true }))];
        return { from, to, items: filterPrefix(words, prefix) };
      }
      const words = firstWords(step);
      if (words.length) {
        const more = lstmt === "setoutput" || words.includes("csv");
        return { from, to, items: filterPrefix(words.map(w => ({ label: w, kind: "value" as const, insert: more || w === "to" ? w + " " : w, then: more })), prefix) };
      }
      if (p0?.kind === "varWrite" || p0?.kind === "listVar") return { from, to, items: filterPrefix(variableItems(data, p0.varKinds), prefix) };
      // A number to type, or a name the app doesn't know: nothing to offer before it is there.
      if (p0 && (p0.kind === "number" || p0.kind === "integer" || p0.kind === "pluginRef")) return null;
      // No first value: straight to its settings.
      if (!p0 && step.args.length) return { from, to, items: filterPrefix(settings(step, "", ""), prefix) };
    }
  }

  if (lstmt === "setoutput" && /^\s*\w+\s+\$[\w.]+\s+$/.test(head))
    return { from, to, items: filterPrefix(["on", "off", "toggle"].map(w => ({ label: w, kind: "value" as const, insert: w })), prefix) };

  // ── The parts after the first word: stopwatch start $…, SetOutput stb 1 on ──
  if (/^\s*stopwatch\s+\w+\s+$/i.test(head))
    return { from, to, items: filterPrefix(variableItems(data, ["stopwatch"]), prefix) };
  if (lstmt === "setoutput") {
    const value = (list: string[]) => ({ from, to, items: filterPrefix(list.map(w => ({ label: w, kind: "value" as const, insert: w })), prefix) });
    if (/^\s*\w+\s+(?:stb|relay)\s+$/i.test(head)) return value(["1", "2", "3", "4"]);
    if (/^\s*\w+\s+io\s+$/i.test(head)) return { from, to, items: filterPrefix(srsNameItems(names.devices, "device", kw), prefix) };
    if (/^\s*\w+\s+(?:(?:stb|relay)|io\s+(?:"[^"]*"|\w+))\s+\d+\s+$/i.test(head)) return value(["on", "off", "toggle"]);
  }

  // ── A condition or an expression about to start: what it can read ──
  if (opts.explicit && !prefix && (/^\s*(?:if|elif|while|switch|repeat)\s+$/i.test(head) || /^\s*wait\s+until\s+$/i.test(head))) {
    const r = completionsAt("$", 1, data?.symbols ?? null, data?.localVariables ?? []);
    if (r) return { from, to, items: r.items.map(i => ({ label: i.label, kind: i.kind === "variable" ? "variable" : i.kind === "io" ? "io" : "property", insert: i.insert, detail: i.detail })) };
  }

  // ── After a `,` (or a positional) on a step line: the remaining named args ──
  if (step && paren < 0 && (/,\s*$/.test(head) || (opts.explicit && /\s$/.test(head)))) {
    const written = head.replace(/^\s*\w+/, "");
    // No target in front: the position is written out here, one axis at a time.
    const typed = step.positional[0]?.kind === "target" && /^\s*[A-Za-z_]\w*\s*=(?!=)/.test(written) && !step.args.some(a => a.arg === "z");
    const items = [...(typed ? axisItems(written, lead) : []), ...settings(step, written, lead)];
    return items.length ? { from, to, items: filterPrefix(items, prefix) } : null;
  }

  // ── A bare word in an expression: functions ──
  if (prefix && data?.symbols?.functions.length && /^[A-Za-z_]/.test(prefix)) {
    const r = completionsAt(before, before.length, data.symbols, data.localVariables);
    if (r) return { from: r.start, to, items: r.items.map(i => ({ label: i.label, kind: "function", insert: i.insert, detail: i.detail })) };
  }
  return null;
}

/**
 * Help for the statement on a line: the catalog syntax + description, or a flow form's. `ref` is
 * the step type (or flow word) to look up in the programming manual.
 */
export function srsLineHelp(line: string, data: SrsCompletionData | null): { title: string; syntax: string; description: string; ref?: string } | null {
  const code = stripComment(line).trim();
  if (!code) return null;
  const word = /^([A-Za-z_]\w*)/.exec(code)?.[1];
  if (code.startsWith("$")) {
    const s = data?.steps.find(x => x.type === (/^\$\w+(\[[^\]]*\])?(\.\w+)?\s*=/.test(code) && !/^\$\w+\.\w+\(/.test(code) ? "SetVariable" : "ListOp"));
    return s ? { title: s.label, syntax: s.syntax, description: s.description, ref: s.type } : null;
  }
  if (!word) return null;
  const step = findStepByKeyword(data, word);
  if (step) return { title: step.label, syntax: step.syntax, description: step.description, ref: step.type };
  const f = FLOW_SNIPPETS.find(x => x.label === word.toLowerCase());
  return f ? { title: f.label, syntax: f.syntax ?? f.detail, description: f.detail, ref: f.label } : null;
}
