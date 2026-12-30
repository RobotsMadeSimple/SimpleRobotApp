import type React from "react";
import {
  Code, Crosshair, FastForward, Flag, Flame, Gauge, GitBranch, Home, MessageSquare, Move3d, MoveUpRight, Pause, Ruler, Settings2, SlidersHorizontal, Spline, Square, Timer, Wrench, Zap,
} from "lucide-react-native";
import { accents, colors } from "@/src/components/ui/kit";
import type { GcodeKind } from "@/src/services/gcodeBlocks";

type Theme = { icon: React.ComponentType<{ size?: number; color?: string }>; color: string; soft: string };

const MOVE = { color: colors.accent, soft: colors.accentSoft };
const SETTING = { color: "#0284c7", soft: "#e0f2fe" };
const FLOW = { color: accents.purple, soft: accents.purpleSoft };
const MACHINE = { color: accents.orange, soft: accents.orangeSoft };
const PLAIN = { color: colors.textMuted, soft: colors.surfaceMuted };

export const GCODE_THEME: Record<GcodeKind, Theme> = {
  rapid:   { icon: FastForward, ...MOVE },
  line:    { icon: MoveUpRight, ...MOVE },
  arc:     { icon: Spline, ...MOVE },
  home:    { icon: Home, ...MOVE },
  feed:    { icon: Gauge, ...SETTING },
  units:   { icon: Ruler, ...SETTING },
  distance: { icon: Move3d, ...SETTING },
  plane:   { icon: Square, ...SETTING },
  setup:   { icon: Settings2, ...SETTING },
  zero:    { icon: Crosshair, ...SETTING },
  wait:    { icon: Timer, color: colors.warning, soft: colors.warningSoft },
  pause:   { icon: Pause, ...FLOW },
  end:     { icon: Flag, ...FLOW },
  spindle: { icon: Zap, ...MACHINE },
  coolant: { icon: Flame, ...MACHINE },
  tool:    { icon: Wrench, ...MACHINE },
  comment: { icon: MessageSquare, ...PLAIN },
  code:    { icon: Code, ...PLAIN },
};

export type GcodeBlockType = {
  kind: GcodeKind; label: string; desc: string; code: string;
  /** The codes it covers, for search; the tile shows the first two. */
  codes: string[];
  ready?: boolean;
};

export type GcodeGroup = Theme & { key: string; label: string; description: string; blocks: GcodeBlockType[] };

/** What Add Step offers, by group. `ready` blocks have nothing to fill in, so they go straight in. */
export const GCODE_GROUPS: GcodeGroup[] = [
  { key: "motion", label: "Motion", icon: Move3d, ...MOVE,
    description: "Move the robot in lines and arcs, or home it.", blocks: [
    { kind: "rapid",   label: "Rapid Move",       desc: "Travel at the rapid speed",      code: "G0", codes: ["G0"] },
    { kind: "line",    label: "Straight Move",    desc: "Move in a line at the feed",     code: "G1", codes: ["G1"] },
    { kind: "arc",     label: "Arc",              desc: "Part of a circle, or all of it", code: "G2", codes: ["G2", "G3"] },
    { kind: "home",    label: "Home",             desc: "Run the homing sequence",        code: "G28", codes: ["G28"], ready: true },
  ] },
  { key: "settings", label: "Motion Settings", icon: SlidersHorizontal, ...SETTING,
    description: "Change how later moves behave: speed, units and zero.", blocks: [
    { kind: "feed",    label: "Feed Rate",        desc: "Speed of the moves after it",    code: "F600", codes: ["F"] },
    { kind: "units",   label: "Units",            desc: "Millimetres or inches",          code: "G21", codes: ["G21", "G20"] },
    { kind: "distance", label: "Positioning",     desc: "Absolute or relative moves",     code: "G90", codes: ["G90", "G91"] },
    { kind: "plane",   label: "Arc Plane",        desc: "The plane arcs are drawn in",    code: "G17", codes: ["G17", "G18", "G19"] },
    { kind: "zero",    label: "Set Position",     desc: "Call this position X, Y, Z",     code: "G92 X0 Y0 Z0", codes: ["G92"] },
  ] },
  { key: "outputs", label: "Outputs & Tools", icon: Zap, ...MACHINE,
    description: "Switch the outputs and change the tool.", blocks: [
    { kind: "spindle", label: "Spindle or Laser", desc: "Switch the output on or off",    code: "M3", codes: ["M3", "M5", "M4"] },
    { kind: "coolant", label: "Coolant or Torch", desc: "Switch the second output on or off", code: "M7", codes: ["M7", "M9", "M8"] },
    { kind: "tool",    label: "Tool Change",      desc: "Ask the operator to fit a tool", code: "M6 T1", codes: ["M6"] },
  ] },
  { key: "flow", label: "Program Flow", icon: GitBranch, ...FLOW,
    description: "Wait, pause or end the program.", blocks: [
    { kind: "wait",    label: "Wait",             desc: "Stay still for some seconds",    code: "G4 P1", codes: ["G4"] },
    { kind: "pause",   label: "Pause",            desc: "Wait for Continue",              code: "M0", codes: ["M0", "M1"], ready: true },
    { kind: "end",     label: "End",              desc: "End of the program",             code: "M30", codes: ["M30", "M2"], ready: true },
  ] },
  { key: "other", label: "Notes & Code", icon: Code, ...PLAIN,
    description: "Leave a note, or type a line of G-code yourself.", blocks: [
    { kind: "comment", label: "Comment",          desc: "A note; it does nothing",        code: ";", codes: [";"] },
    { kind: "code",    label: "Code",             desc: "Type a line of G-code",          code: "", codes: [] },
  ] },
];

/** The groups with only the blocks that match: by code ("g01", "M9"), or by name, description or group. */
export function searchGcodeBlocks(query: string): GcodeGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return GCODE_GROUPS;
  const code = q.replace(/^([gm])0+(?=[0-9])/, "$1");
  const keep = (test: (b: GcodeBlockType, group: string) => boolean) =>
    GCODE_GROUPS.map(g => ({ ...g, blocks: g.blocks.filter(b => test(b, g.label)) })).filter(g => g.blocks.length > 0);
  const exact = keep(b => b.codes.some(c => c.toLowerCase() === code));
  if (exact.length) return exact;
  return keep((b, group) => [b.label, b.desc, group].some(t => t.toLowerCase().includes(q)) || b.codes.some(c => c.toLowerCase().startsWith(code)));
}
