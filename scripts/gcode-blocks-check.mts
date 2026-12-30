// Checks src/services/gcodeBlocks.ts: `npx tsx scripts/gcode-blocks-check.mts`
import assert from "node:assert/strict";
import {
  formCovers, kindOf,
  describeLine, insertLines, isDisabledLine, kindOf, linesOf, moveLine, parseLine, rowsOf, setCode, setComment, setWord, START_STATE, textOf, toggleLine,
} from "../src/services/gcodeBlocks";

const kind = (t: string, motion: 0 | 1 | 2 | 3 | null = null) => kindOf(parseLine(t), { ...START_STATE, motion });
for (const [text, want] of [
  ["G0 X1", "rapid"], ["g01x5y2f300", "line"], ["G2 X1 I2", "arc"], ["G03 X1 R5", "arc"], ["G4 P1.5", "wait"], ["G28", "home"],
  ["G92 X0", "zero"], ["G10 L20 P1 X0", "zero"], ["G21 G90", "setup"], ["G21", "units"], ["G90", "distance"], ["G17", "plane"], ["G21 F300", "setup"], ["F300", "feed"], ["f 300", "feed"], ["S500", "spindle"], ["M3 S1000", "spindle"], ["M5", "spindle"], ["T2 M6", "tool"],
  ["M0", "pause"], ["M30", "end"], ["; hello", "comment"], ["(hello)", "comment"], ["G81 X1", "code"], ["#1=2", "code"], ["m7", "coolant"], ["M9", "coolant"], ["M48", "code"], ["O1000", "code"], ["X5", "code"],
] as const) assert.equal(kind(text), want, text);
assert.equal(kind("X5 Y2", 1), "line");
assert.equal(kind("X5 Y2", 0), "rapid");
assert.equal(kind("G90 G1 X5"), "line");

assert.equal(describeLine("G1 X10 Y-2.5 F600 (edge)", START_STATE).name, "G1 X10 Y-2.5 F600");
assert.deepEqual(describeLine("G1 X10 Y-2.5 F600 (edge)", START_STATE).details, ["feed 600 mm/min", "edge"]);
assert.equal(describeLine("  G1 X10 Y-2.5 F600 (edge)", START_STATE).code, "");
assert.equal(describeLine("M7 (torch)", START_STATE).code, "M7");
assert.equal(describeLine("; hello", START_STATE).code, "");
assert.equal(describeLine("X10", { motion: 1, absolute: false, inches: true }).title, "Straight Move, Relative");
assert.equal(describeLine("G21 G90 G17", START_STATE).name, "mm, absolute positions, arcs in XY");
assert.equal(describeLine("G21 G90 G17", START_STATE).title, "Units, Positioning, Arc Plane");
assert.equal(describeLine("F300", START_STATE).name, "300 mm/min");
assert.equal(describeLine("G2 I-5 J0", START_STATE).title, "Full Circle, Clockwise");

// Only the word being edited changes.
assert.equal(setWord("N10 G1 X10 Y5 (keep) ; and this", "X", "12.5"), "N10 G1 X12.5 Y5 (keep) ; and this");
assert.equal(setWord("G1 X10 F300", "Y", "4"), "G1 X10 Y4 F300");
assert.equal(setWord("G1 X10 Y5", "X", ""), "G1 Y5");
assert.equal(setWord("G1 X10", "X", "-"), "G1 X-");
assert.equal(setWord("G1 (note)", "Z", "3"), "G1 Z3 (note)");
assert.equal(setWord("", "F", "300"), "F300");
assert.equal(setCode("G20 G90", ["G20", "G21"], "G21"), "G21 G90");
assert.equal(setCode("G90", ["G20", "G21"], "G21"), "G90 G21");
assert.equal(setCode("G21 G90", ["G90", "G91"], ""), "G21");
assert.equal(setCode("G02 X1 R3", ["G2", "G3"], "G3"), "G3 X1 R3");
assert.equal(setCode("G2 X1 R3", ["G2", "G3"], "G2"), "G2 X1 R3");
assert.equal(setComment("(old)", "new (x)"), "(new x)");
assert.equal(setComment("; old", "new"), "; new");

// Off and on again gives the same line; ordinary comments are not switched-off code.
for (const t of ["G1 X5", "M3 S1000", "X4 Y3 (a)"]) { assert.ok(isDisabledLine(toggleLine(t)), t); assert.equal(toggleLine(toggleLine(t)), t); }
for (const t of ["; X axis first", "; Tool change", "(G1 X5)", "; made by CAM 2", "G1 X5"]) assert.ok(!isDisabledLine(t), t);

// Text to lines and back, ids kept around the edit.
const text = "G21\r\nG1 X1\n\nX2\n";
const a = linesOf(text);
assert.equal(textOf(a), "G21\nG1 X1\n\nX2\n");
const b = linesOf("G21\nG1 X1\nY9\n\nX2\n", a);
assert.deepEqual([b[0].id, b[1].id, b[3].id, b[4].id], [a[0].id, a[1].id, a[2].id, a[3].id]);
assert.equal(linesOf(textOf(a), a), a);
const dup = linesOf("X1\nX1\nX1", linesOf("X1\nX1"));
assert.equal(new Set(dup.map(l => l.id)).size, 3);

const rows = rowsOf(a);
assert.deepEqual(rows.map(r => r.number), [1, 2, 4]);
assert.equal(rows[2].before.motion, 1);
assert.equal(textOf(insertLines(a, undefined, ["M30"])), "G21\nG1 X1\n\nX2\nM30\n");
assert.equal(textOf(insertLines(a, null, ["%"])), "%\nG21\nG1 X1\n\nX2\n");
assert.equal(textOf(insertLines(a, a[0].id, ["G90"])), "G21\nG90\nG1 X1\n\nX2\n");
assert.equal(textOf(moveLine(a, a[3].id, a[0].id)), "G21\nX2\nG1 X1\n\n");
assert.equal(textOf(moveLine(a, a[1].id, null)), "G1 X1\nG21\n\nX2\n");

assert.deepEqual(rowsOf(linesOf("G1 X1\nM30\nX2")).map(r => r.ended), [false, false, true]);

// Unchanged lines keep their row, and an edit reaches the rows it changes the meaning of.
const r1 = linesOf(["G1 X1", "X2", "X3"].join("\n")), before = rowsOf(r1);
assert.equal(rowsOf(r1)[2], before[2]);
const after = rowsOf(r1.map((l, i) => (i === 0 ? { ...l, text: "G0 X1" } : l)));
assert.deepEqual(after.map(r => r.before.motion), [null, 0, 0]);

// The line itself shows in a step's form only when it holds something the fields don't.
const covered = (t: string) => { const p = parseLine(t); return formCovers(p, kindOf(p, START_STATE)); };
for (const t of ["G90", "g1 x3 f300", "N10 G01 X1 Y2 Z3 A90", "G2 X5 Y0 I2.5 J0", "M7", "M3 S1000", "G4 P1", "F600", "; note"]) assert.ok(covered(t), t);
for (const t of ["G90 G40", "G1 X3 F300 (edge)", "G1 X1 M3", "G28 X0", "M30", "G92.1", "hello!", "M7 M3"]) assert.ok(!covered(t), t);

const big = Array.from({ length: 100_000 }, (_, i) => `G1 X${i} Y${i % 7} F600`).join("\n");
const t0 = performance.now(); rowsOf(linesOf(big)); const took = performance.now() - t0;
assert.ok(took < 1500, `100 000 lines took ${took} ms`);
console.log(`all gcode block checks passed (100 000 lines in ${Math.round(took)} ms)`);
