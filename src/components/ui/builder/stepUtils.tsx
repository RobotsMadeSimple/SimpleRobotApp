import {
  ArrowRight,
  Bookmark,
  Camera,
  Circle,
  FileDown,
  ChevronsRight,
  GitBranch,
  CornerUpLeft,
  Clock,
  Cpu,
  FileCode,
  Brackets,
  Cylinder,
  Gauge,
  Scale,
  Globe,
  Grid3x3,
  Hash,
  MoveHorizontal,
  HelpCircle,
  Hourglass,
  ImagePlus,
  Inbox,
  Layers,
  LucideIcon,
  Move3d,
  SlidersHorizontal,
  Timer,
  MessageSquare,
  OctagonX,
  PauseCircle,
  Play,
  Plug,
  Radio,
  RefreshCw,
  RotateCw,
  Repeat2,
  ScanSearch,
  Square,
  Wrench,
  Home,
  LocateFixed,
  Zap,
  StickyNote,
  SkipForward,
  CornerDownLeft,
  Flag,
  TriangleAlert,
  Split,
  ShieldCheck,
  MapPin,
  Percent,
  MessageCircleQuestionMark,
  Spline,
  Rotate3d,
  PackagePlus,
  PackageX,
  Crosshair,
  CircleStop,
  Terminal,
} from "lucide-react-native";
import React from "react";
import { ConditionGroup, FieldSpec, Grid, POINT_AXES, Point, ProgramStep, ProgramVariable, RobotStack, StepType, THREAD_PRESETS } from "@/src/models/robotModels";
import { accents, colors } from "@/src/components/ui/kit";
import { findPluginStep, pluginDisplayName } from "./usePluginContributions";
import { outputsSummary, paramsSummary } from "./pluginSteps";
import { mapStepTree } from "@/src/models/stepTree";
import { conveyorLabel } from "@/src/models/conveyors";
import { blockBodyFrames, type ScopeFrame } from "./scopeFrames";
import { stepSpecFor } from "./useStepCatalog";
import { savePositionSummary } from "./savePosition";

// ── ID generation ──────────────────────────────────────────────────────────────

export function newId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
}

// ── Point target resolution ─────────────────────────────────────────────────────

/**
 * The display name for a move step's saved-point target. Prefers the live point
 * looked up by stable id (so a rename shows the new name immediately), falls back
 * to the cached pointName, and flags an orphaned reference as "⚠ missing point"
 * rather than letting a move step render blank.
 *
 * `points` is optional: when it is omitted (callers without the list) the cached
 * pointName is shown as-is and nothing is flagged missing.
 */
export function movePointName(step: ProgramStep, points: Point[] | undefined, emptyLabel: string): string {
  if (step.pointId) {
    const live = points?.find(p => p.id === step.pointId);
    if (live) return live.name;
    // Id no longer resolves: fall back to the cached name only if it still names a
    // real point; otherwise the reference is orphaned.
    if (step.pointName && (!points || points.some(p => p.name === step.pointName))) return step.pointName;
    return "⚠ missing point";
  }
  if (step.pointName) {
    if (points && points.length > 0 && !points.some(p => p.name === step.pointName)) {
      return `⚠ ${step.pointName} (missing)`;
    }
    return step.pointName;
  }
  return typedPosition(step) ?? emptyLabel;
}

/** "x 100, y 100, z 100" for a move with no target and fixed axes (`MoveL x=100, …`); else null. */
export function typedPosition(step: ProgramStep): string | null {
  if (step.pointId || step.pointName || step.pointNameExpr || step.varPointName || step.gridPoint || step.stackPoint) return null;
  const parts = POINT_AXES.flatMap(a => {
    const key = `override${a.toUpperCase()}`;
    const v = step.expressions?.[key] ?? (step as unknown as Record<string, unknown>)[key];
    return v == null || v === "" ? [] : [`${a} ${v}`];
  });
  return parts.length > 0 ? parts.join(", ") : null;
}

/**
 * One-time self-migration: give move steps that reference a point only by name a
 * stable pointId (looked up from the live points), so future renames can't break
 * the link. Steps that already have a pointId, or that target a grid/stack/variable,
 * are left untouched. Pure — returns new objects only where something changed.
 */
export function backfillPointIds(steps: ProgramStep[], points: Point[] | undefined): ProgramStep[] {
  if (!points || points.length === 0) return steps;
  const idByName = new Map(points.map(p => [p.name, p.id] as const));
  const isMove = (t: StepType) => t === "MoveL" || t === "MoveJ" || t === "JumpL" || t === "JumpJ";
  // Every nested body (loop, if/else, switch, try/catch) via stepTree.
  return steps.map(root => mapStepTree(root, s => {
    if (isMove(s.type) && s.pointName && !s.pointId
        && !s.gridPoint && !s.stackPoint && !s.varPointName && !s.pointNameExpr) {
      const id = idByName.get(s.pointName);
      if (id) return { ...s, pointId: id };
    }
    return s;
  }));
}

// ── Step label ─────────────────────────────────────────────────────────────────

export function stepLabel(step: ProgramStep, points?: Point[]): string {
  switch (step.type) {
    case "MoveL":
    case "MoveJ":
    case "JumpL":
    case "JumpJ": {
      const offsetKeys    = ["offsetX","offsetY","offsetZ","offsetRX","offsetRY","offsetRZ"];
      const toolOffKeys   = ["toolOffsetX","toolOffsetY","toolOffsetZ","toolOffsetRX","toolOffsetRY","toolOffsetRZ"];
      const overrideKeys  = ["overrideX","overrideY","overrideZ","overrideRX","overrideRY","overrideRZ"];
      const hasOffset     = offsetKeys.some(k   => (step as any)[k] != null || step.expressions?.[k] != null);
      const hasToolOff    = toolOffKeys.some(k  => (step as any)[k] != null || step.expressions?.[k] != null);
      const hasOverride   = overrideKeys.some(k => (step as any)[k] != null || step.expressions?.[k] != null);
      const suffix = [
        hasToolOff  ? "toolOffset" : null,
        hasOffset   ? "offset"     : null,
        hasOverride && !typedPosition(step) ? "override" : null,
        moveStopTag(step),
      ].filter(Boolean).join("  ");
      const base = step.gridPoint
        ? `${step.type}  →  Grid Point`
        : step.stackPoint
        ? `${step.type}  →  Stack Point`
        : step.varPointName
        ? `${step.type}  →  $${step.varPointName}[${step.varPointIndex ?? "0"}]`
        : step.pointNameExpr
        ? `${step.type}  →  ${step.pointNameExpr}`
        : `${step.type}  →  ${movePointName(step, points, "Current Position")}`;
      return suffix ? `${base}  (${suffix})` : base;
    }
    case "SetOutput": {
      const card  = step.outputCard ?? "stb";
      const num   = step.outputNumber ?? 1;
      const val   = step.outputValue ? "ON" : "OFF";
      const pulse = step.pulseMs && step.pulseMs > 0 ? `  pulse ${step.pulseMs} ms` : "";
      if (card === "relay") return `Relay ${num}  →  ${val}${pulse}`;
      if (card === "io")  return `IO · Pin ${num}  →  ${val}${pulse}`;
      return `STB · Output ${num}  →  ${val}${pulse}`;
    }
    case "Tare":
      return `Tare Load Cell${step.loadCellPin != null ? `  (Pin ${step.loadCellPin})` : ""}`;
    case "ReadLoadCell":
      return `Read Load Cell  →  $${step.variableName ?? "?"}${step.loadCellUnit ? `  (${step.loadCellUnit})` : ""}`;
    case "StartRecording":
      return `Start Recording${step.recordValueExpr ? `  ${step.recordValueExpr}` : step.loadCellPin != null ? `  (Pin ${step.loadCellPin})` : ""}  →  $${step.recordVariableName ?? "?"}`;
    case "StopRecording":
      return `Stop Recording${step.loadCellPin != null ? `  (Pin ${step.loadCellPin})` : step.recordVariableName ? `  $${step.recordVariableName}` : ""}`;
    case "ExportData":
      return `Export ${(step.exportFormat ?? "csv").toUpperCase()}  →  ${step.exportPath ?? "?"}`;
    case "Wait": {
      if (step.waitMode === 'condition') {
        const g = step.waitCondition;
        const condStr = g && (g.items ?? []).length > 0
          ? ((g.items ?? []).length === 1 ? conditionItemText(g.items[0])
              : conditionHasMixedJoins(g) ? conditionGroupText(g) : `${g.combinator} of ${(g.items ?? []).length} conds`)
          : "condition";
        return step.waitTimeoutMs ? `Wait  ${condStr}  (${step.waitTimeoutMs} ms max)` : `Wait  ${condStr}`;
      }
      const waitExpr = step.expressions?.waitMs;
      return `Wait  ${waitExpr ?? `${step.waitMs ?? 0} ms`}`;
    }
    case "Loop": {
      if (step.loopMode === 'forEach')
        return `For Each  $${step.forEachVariableName ?? "?"}`;
      if (step.loopMode === 'while') {
        const g = step.loopWhileCondition;
        if (!g || (g.items ?? []).length === 0) return "While  (no condition)";
        if ((g.items ?? []).length === 1) return `While  ${conditionItemText(g.items[0])}`;
        return conditionHasMixedJoins(g) ? `While  ${conditionGroupText(g)}` : `While  ${g.combinator} of ${(g.items ?? []).length} conditions`;
      }
      const loopExpr = step.expressions?.loopCount;
      const loopVal  = loopExpr ? loopExpr : (step.loopCount === 0 ? "∞" : (step.loopCount ?? 1));
      return `Loop  ×${loopVal}`;
    }
    case "StatusUpdate": return step.statusMessage ? `"${step.statusMessage}"` : "Status update";
    case "CallRoutine":  return step.routineName ? `Routine → ${step.routineName}` : "Call Routine";
    case "RunVision":    return step.visionProgramName ? `Vision → ${step.visionProgramName}` : "Run Vision";
    case "SaveImage":    return step.saveImagePath ? `Save Image  →  ${step.saveImagePath}` : "Save Image";
    case "SetSpeedL":
    case "SetSpeedJ": {
      const label  = step.type === "SetSpeedL" ? "Set Linear Speed" : "Set Joint Speed";
      const parts: string[] = [];
      if (step.speed != null) parts.push(`${step.speed} mm/s`);
      if (step.accel != null) parts.push(`accel ${step.accel}`);
      if (step.decel != null) parts.push(`decel ${step.decel}`);
      return parts.length ? `${label}  →  ${parts.join("  ·  ")}` : label;
    }
    case "SetBlendRadius": return `Set Blend Radius  →  ${step.blendRadius ?? 0} mm`;
    case "SetVariable":   return fmtSetVar(step.variableName, step.variableExpr);
    case "PauseProgram":  return "Pause Program";
    case "IfCondition": {
      const g = step.condition;
      if (!g || (g.items ?? []).length === 0) return "If (no conditions)";
      if ((g.items ?? []).length === 1) return `If  ${conditionItemText(g.items[0])}`;
      return conditionHasMixedJoins(g) ? `If  ${conditionGroupText(g)}` : `If  ${g.combinator} of ${(g.items ?? []).length} conditions`;
    }
    case "SetTool":    return step.toolName  ? `Set Tool  →  ${step.toolName}`  : "Set Tool  →  None";
    case "SetLocal":   return step.localName ? `Set Local  →  ${step.localName}` : "Set Local  →  None";
    case "ClearLocal": return "Clear Local";
    case "RunHoming":  return "Run Homing";
    case "SetJointPosition": {
      const names = ["J1/X", "Horizontal/Y", "Vertical/Z", "J4/RZ"];
      const jn = names[step.jointIndex ?? 0] ?? `#${step.jointIndex ?? 0}`;
      const v  = step.expressions?.jointValue ?? `${step.jointValue ?? 0}`;
      return `Set Joint  →  ${jn}  =  ${v}`;
    }
    case "AuxMove": {
      const axis = step.auxAxisIndex ?? 0;
      const isAbs = step.auxAbsolute;
      const tag = moveStopTag(step);
      const withTag = (label: string) => tag ? `${label}  (${tag})` : label;
      if (step.auxUnit && step.auxDistance != null) {
        const val = isAbs ? `→ ${step.auxDistance}` : (step.auxDistance >= 0 ? `+${step.auxDistance}` : `${step.auxDistance}`);
        return withTag(`Aux Move  ·  Axis ${axis}  ·  ${val} ${step.auxUnit}`);
      }
      if (step.auxSteps != null) {
        const val = isAbs ? `→ ${step.auxSteps}` : (step.auxSteps >= 0 ? `+${step.auxSteps}` : `${step.auxSteps}`);
        return withTag(`Aux Move  ·  Axis ${axis}  ·  ${val} steps`);
      }
      return withTag(`Aux Move  ·  Axis ${axis}`);
    }
    case "AuxContinuous":
      return `Aux Run  ·  Axis ${step.auxAxisIndex ?? 0}  ·  ${step.auxVelocity ?? 800} steps/s`;
    case "AuxStop":
      return "Aux Stop";
    case "AuxEnable":
      return `Aux Motors ${step.auxEnable === false ? "OFF" : "ON"}`;
    case "GripperAction": {
      const ga = step.gripperAction ?? "Open";
      const detail = ga === "GripTo" ? `Grip to ${step.gripTargetMm ?? "?"} mm` : ga;
      const tag = moveStopTag(step);
      return `Gripper  ·  Axis ${step.auxAxisIndex ?? 0}  ·  ${detail}${tag ? `  (${tag})` : ""}`;
    }
    case "ConveyorAction": {
      const a = step.conveyorAction ?? "RunForward";
      const label = a === "RunForward" ? "Run ▶" : a === "RunReverse" ? "Run ◀" : "Stop";
      return `Conveyor  ·  Axis ${step.auxAxisIndex ?? 0}  ·  ${label}`;
    }
    case "RotaryIndex": {
      const dir = (step.rotaryDirection ?? 1) < 0 ? "−" : "+";
      return `Rotary Index  ·  Axis ${step.auxAxisIndex ?? 0}  ·  ${dir}${step.rotaryCount ?? 1}`;
    }
    case "SiloAction":
      return `Silo  ·  Axis ${step.auxAxisIndex ?? 0}  ·  ${siloActionLabel(step)}`;
    case "ConveyorTrack":
      return step.conveyorId ? `Track  ·  ${conveyorLabel(step.conveyorId)}` : "Track Conveyor Part";
    case "ConveyorEndTracking":
      return step.conveyorId ? `End Tracking  ·  ${conveyorLabel(step.conveyorId)}` : "End Tracking";
    case "ConveyorAddPart": {
      const at = step.expressions?.partOffsetMm ?? `${step.partOffsetMm ?? 0} mm`;
      return step.conveyorId ? `Add Part  ·  ${conveyorLabel(step.conveyorId)}  @ ${at}` : "Add Conveyor Part";
    }
    case "ConveyorClearQueue":
      return step.conveyorId ? `Clear Queue  ·  ${conveyorLabel(step.conveyorId)}` : "Clear Conveyor Queue";
    case "StartBackground":
      return step.backgroundProgramName ? `Start Background  →  ${step.backgroundProgramName}` : "Start Background";
    case "StopBackground":
      return step.backgroundProgramName ? `Stop Background  →  ${step.backgroundProgramName}` : "Stop Background";
    case "WaitForBackground":
      return step.backgroundProgramName ? `Wait for  →  ${step.backgroundProgramName}` : "Wait for Background";
    case "StopwatchControl":
      return step.stopwatchVariableName
        ? `${step.stopwatchAction ?? "?"} $${step.stopwatchVariableName}`
        : `Stopwatch ${step.stopwatchAction ?? "?"}`;
    case "CncProgram":
      return step.cncDxfFile ?? "(no DXF selected)";
    case "GcodeProgram":
      return step.gcodeFile ? `G-code: ${step.gcodeFile}` : step.gcodeText?.trim() ? "G-code" : "G-code (no file selected)";
    case "HttpRequest": {
      const host = step.jsonUrl ? (() => { try { return new URL(step.jsonUrl).host; } catch { return step.jsonUrl; } })() : "no URL";
      const mode = step.jsonWaitForResponse === false ? "fire & continue" : "wait";
      return `HTTP Request  →  ${host}  (${mode})`;
    }
    case "CaptureImage":
      return step.captureImageVariableName
        ? `Capture Image  →  $${step.captureImageVariableName}`
        : "Capture Image";
    case "HttpReceive":
      return step.httpReceiveName
        ? `HTTP Receive  ←  ${step.httpReceiveName}`
        : "HTTP Receive";
    case "SerialCommand": {
      const target = serialStepTarget(step);
      const dev = step.serialDeviceName ? `  ·  ${step.serialDeviceName}` : "";
      return `Serial  →  ${target}${dev}`;
    }
    case "Plugin":
      return pluginStepTitle(step);
    case "Unknown":
      return step.unknownStepType ? `Unknown (${step.unknownStepType})` : "Unknown Step";
    // Program editor v2
    case "Note":
      return (step.comment ?? "").split("\n")[0].trim() || (step.noteStyle === "section" ? "Section" : "Note");
    case "LoopControl":
      return step.loopControl === "continue" ? "Next Iteration" : "Break Loop";
    case "EndProgram":
      return step.statusMessage ? `End Program: ${step.statusMessage}` : "End Program";
    case "RaiseError":
      return step.errorMessage ? `Raise Error: ${step.errorMessage}` : "Raise Error";
    case "Switch":
      return step.switchExpr ? `Switch ${step.switchExpr}` : "Switch";
    case "ListOp":
      return step.variableName ? `$${step.variableName}.${step.listAction ?? "append"}` : "List";
    case "Prompt":
      return step.promptMessage ? `Prompt: ${step.promptMessage}` : "Prompt";
    case "Try":
      return step.tryRetries ? `Try  (retry ×${step.tryRetries})` : "Try";
    case "SetSpeedFactor":
      return `Speed Factor  →  ${step.expressions?.speedFactor ?? `${step.speedFactor ?? 100} %`}`;
    case "SavePosition":
      return step.savePositionTo === "point" || !step.variableName
        ? `Save Position  →  ${movePointName(step, points, "?")}`
        : `Save Position  →  ${step.variableName ? `$${step.variableName}` : "?"}`;
    case "MoveC":
      return `MoveC  →  ${movePointName(step, points, "?")}`;
    case "MoveJoints":
      return `MoveJoints  →  ${jointsSummary(step)}`;
    case "Return":
      return "Return";
    default:              return step.type;
  }
}

// ── Step icon ─────────────────────────────────────────────────────────────────

export function StepIcon({ type, size = 16, color = colors.textMuted }: { type: StepType; size?: number; color?: string }) {
  switch (type) {
    case "MoveL":
    case "MoveJ":        return <ArrowRight    size={size} color={color} />;
    case "JumpL":
    case "JumpJ":        return <ArrowRight    size={size} color={color} />;
    case "SetOutput":    return <Zap           size={size} color={color} />;
    case "Tare":         return <Scale         size={size} color={color} />;
    case "ReadLoadCell": return <Gauge         size={size} color={color} />;
    case "StartRecording": return <Circle      size={size} color={color} />;
    case "StopRecording":  return <Square      size={size} color={color} />;
    case "ExportData":     return <FileDown    size={size} color={color} />;
    case "Wait":         return <Clock         size={size} color={color} />;
    case "Loop":         return <RefreshCw     size={size} color={color} />;
    case "StatusUpdate": return <MessageSquare size={size} color={color} />;
    case "CallRoutine":  return <Repeat2       size={size} color={color} />;
    case "RunVision":    return <ScanSearch    size={size} color={color} />;
    case "SaveImage":    return <ImagePlus    size={size} color={color} />;
    case "SetSpeedL":
    case "SetSpeedJ":    return <Gauge         size={size} color={color} />;
    case "SetBlendRadius": return <CornerUpLeft size={size} color={color} />;
    case "SetVariable":  return <Hash          size={size} color={color} />;
    case "PauseProgram": return <PauseCircle   size={size} color={color} />;
    case "Label":        return <Bookmark      size={size} color={color} />;
    case "GoToLabel":    return <CornerUpLeft  size={size} color={color} />;
    case "IfCondition":  return <GitBranch     size={size} color={color} />;
    case "SetTool":        return <Wrench        size={size} color={color} />;
    case "SetLocal":
    case "ClearLocal":     return <Grid3x3       size={size} color={color} />;
    case "RunHoming":      return <Home          size={size} color={color} />;
    case "SetJointPosition": return <LocateFixed size={size} color={color} />;
    case "AuxMove":            return <ChevronsRight size={size} color={color} />;
    case "AuxContinuous":      return <Play          size={size} color={color} />;
    case "AuxStop":            return <OctagonX      size={size} color={color} />;
    case "AuxEnable":          return <Zap           size={size} color={color} />;
    case "GripperAction":      return <Brackets      size={size} color={color} />;
    case "ConveyorAction":     return <MoveHorizontal size={size} color={color} />;
    case "RotaryIndex":        return <RotateCw      size={size} color={color} />;
    case "SiloAction":         return <Cylinder      size={size} color={color} />;
    case "ConveyorTrack":      return <Crosshair     size={size} color={color} />;
    case "ConveyorEndTracking": return <CircleStop   size={size} color={color} />;
    case "ConveyorAddPart":    return <PackagePlus   size={size} color={color} />;
    case "ConveyorClearQueue": return <PackageX      size={size} color={color} />;
    case "StartBackground":    return <Layers        size={size} color={color} />;
    case "StopBackground":     return <Square        size={size} color={color} />;
    case "WaitForBackground":  return <Hourglass     size={size} color={color} />;
    case "StopwatchControl":   return <Timer         size={size} color={color} />;
    case "ThreadMove":         return <RotateCw      size={size} color={color} />;
    case "CncProgram":         return <Cpu           size={size} color={color} />;
    case "GcodeProgram":       return <FileCode      size={size} color={color} />;
    case "HttpRequest":       return <Globe         size={size} color={color} />;
    case "CaptureImage":       return <Camera        size={size} color={color} />;
    case "HttpReceive":        return <Inbox         size={size} color={color} />;
    case "SerialCommand":      return <Terminal      size={size} color={color} />;
    case "Plugin":             return <Plug          size={size} color={color} />;
    case "Note":               return <StickyNote    size={size} color={color} />;
    case "LoopControl":        return <SkipForward   size={size} color={color} />;
    case "Return":             return <CornerDownLeft size={size} color={color} />;
    case "EndProgram":         return <Flag          size={size} color={color} />;
    case "RaiseError":         return <TriangleAlert size={size} color={color} />;
    case "Switch":             return <Split         size={size} color={color} />;
    case "Try":                return <ShieldCheck   size={size} color={color} />;
    case "SavePosition":       return <MapPin        size={size} color={color} />;
    case "SetSpeedFactor":     return <Percent       size={size} color={color} />;
    case "ListOp":             return <Hash          size={size} color={color} />;
    case "Prompt":             return <MessageCircleQuestionMark size={size} color={color} />;
    case "MoveC":              return <Spline        size={size} color={color} />;
    case "MoveJoints":         return <Rotate3d      size={size} color={color} />;
    case "Unknown":            return <HelpCircle    size={size} color={color} />;
    default:               return <Cpu           size={size} color={color} />;
  }
}

// ── Step theme ────────────────────────────────────────────────────────────────

export const STEP_THEME: Record<string, { accent: string; iconBg: string; iconColor: string; label: string }> = {
  MoveL:        { accent: "#2563eb", iconBg: "#dbeafe", iconColor: "#2563eb", label: "Move Linear"  },
  MoveJ:        { accent: "#2563eb", iconBg: "#dbeafe", iconColor: "#2563eb", label: "Move Joint"   },
  JumpL:        { accent: "#0891b2", iconBg: "#cffafe", iconColor: "#0891b2", label: "Jump Linear"  },
  JumpJ:        { accent: "#0891b2", iconBg: "#cffafe", iconColor: "#0891b2", label: "Jump Joint"   },
  SetOutput:    { accent: "#ea580c", iconBg: "#fed7aa", iconColor: "#ea580c", label: "Set Output"   },
  Tare:         { accent: "#0d9488", iconBg: "#ccfbf1", iconColor: "#0d9488", label: "Tare Load Cell" },
  ReadLoadCell: { accent: "#0d9488", iconBg: "#ccfbf1", iconColor: "#0d9488", label: "Read Load Cell" },
  StartRecording:{ accent: "#0d9488", iconBg: "#ccfbf1", iconColor: "#0d9488", label: "Start Recording" },
  StopRecording: { accent: "#0d9488", iconBg: "#ccfbf1", iconColor: "#0d9488", label: "Stop Recording" },
  ExportData:    { accent: "#0f766e", iconBg: "#ccfbf1", iconColor: "#0f766e", label: "Export Data" },
  Wait:         { accent: "#d97706", iconBg: "#fde68a", iconColor: "#b45309", label: "Wait"         },
  Loop:         { accent: "#7c3aed", iconBg: "#ddd6fe", iconColor: "#7c3aed", label: "Loop"         },
  StatusUpdate: { accent: "#475569", iconBg: "#e2e8f0", iconColor: "#475569", label: "Status Update"},
  CallRoutine:  { accent: "#16a34a", iconBg: "#bbf7d0", iconColor: "#16a34a", label: "Call Routine" },
  SetSpeedL:    { accent: "#0284c7", iconBg: "#e0f2fe", iconColor: "#0284c7", label: "Set Speed (Linear)" },
  SetSpeedJ:    { accent: "#0d9488", iconBg: "#ccfbf1", iconColor: "#0d9488", label: "Set Speed (Joint)"  },
  SetBlendRadius: { accent: "#0284c7", iconBg: "#e0f2fe", iconColor: "#0284c7", label: "Set Blend Radius" },
  SetVariable:  { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "Set Variable"       },
  PauseProgram: { accent: "#374151", iconBg: "#f3f4f6", iconColor: "#374151", label: "Pause Program"  },
  Label:        { accent: "#0891b2", iconBg: "#e0f2fe", iconColor: "#0891b2", label: "Label"          },
  GoToLabel:    { accent: "#0891b2", iconBg: "#e0f2fe", iconColor: "#0891b2", label: "Go To Label"    },
  IfCondition:  { accent: "#0891b2", iconBg: "#e0f2fe", iconColor: "#0891b2", label: "If Condition"    },
  SetTool:      { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "Set Tool"    },
  SetLocal:     { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "Set Local"   },
  ClearLocal:   { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "Clear Local" },
  RunHoming:     { accent: "#dc2626", iconBg: "#fee2e2", iconColor: "#dc2626", label: "Run Homing"         },
  SetJointPosition: { accent: "#d97706", iconBg: "#fef3c7", iconColor: "#d97706", label: "Set Joint"       },
  AuxMove:       { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "Aux Move"           },
  AuxContinuous: { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "Aux Continuous Run" },
  AuxStop:       { accent: "#dc2626", iconBg: "#fee2e2", iconColor: "#dc2626", label: "Aux Stop"           },
  AuxEnable:     { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "Aux Motor Enable"   },
  GripperAction:  { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "Gripper"            },
  ConveyorAction: { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "Conveyor"           },
  RotaryIndex:    { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "Rotary Index"       },
  SiloAction:     { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "Silo"               },
  ConveyorTrack:       { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "Conveyor Track"       },
  ConveyorEndTracking: { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "Conveyor End Tracking" },
  ConveyorAddPart:     { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "Conveyor Add Part"    },
  ConveyorClearQueue:  { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "Conveyor Clear Queue" },
  RunVision:        { accent: "#0891b2", iconBg: "#cffafe", iconColor: "#0891b2", label: "Run Vision"          },
  SaveImage:        { accent: "#0891b2", iconBg: "#cffafe", iconColor: "#0891b2", label: "Save Image"          },
  StartBackground:  { accent: "#16a34a", iconBg: "#dcfce7", iconColor: "#16a34a", label: "Start Background"   },
  StopBackground:   { accent: "#dc2626", iconBg: "#fee2e2", iconColor: "#dc2626", label: "Stop Background"    },
  WaitForBackground:{ accent: "#d97706", iconBg: "#fde68a", iconColor: "#b45309", label: "Wait for Background"},
  StopwatchControl: { accent: "#0891b2", iconBg: "#e0f2fe", iconColor: "#0891b2", label: "Stopwatch"          },
  ThreadMove:       { accent: "#2563eb", iconBg: "#dbeafe", iconColor: "#2563eb", label: "Thread Move"        },
  CncProgram:       { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "CNC Program"         },
  GcodeProgram:     { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "G-code Program"     },
  HttpRequest:     { accent: "#0f766e", iconBg: "#ccfbf1", iconColor: "#0f766e", label: "HTTP Request"        },
  CaptureImage:     { accent: "#0891b2", iconBg: "#e0f2fe", iconColor: "#0891b2", label: "Capture Image"       },
  HttpReceive:      { accent: "#0f766e", iconBg: "#ccfbf1", iconColor: "#0f766e", label: "HTTP Receive"        },
  SerialCommand:    { accent: "#0f766e", iconBg: "#ccfbf1", iconColor: "#0f766e", label: "Send Serial Command" },
  // Ink/slate: the one kit tone no built-in family uses, so plugin blocks read as "external".
  Plugin:           { accent: colors.surfaceDark, iconBg: colors.border, iconColor: colors.surfaceDark, label: "Plugin" },
  // Program editor v2
  Note:             { accent: "#64748b", iconBg: "#f1f5f9", iconColor: "#64748b", label: "Note"                },
  LoopControl:      { accent: "#7c3aed", iconBg: "#ddd6fe", iconColor: "#7c3aed", label: "Break / Next"        },
  Return:           { accent: "#16a34a", iconBg: "#bbf7d0", iconColor: "#16a34a", label: "Return"              },
  EndProgram:       { accent: "#374151", iconBg: "#f3f4f6", iconColor: "#374151", label: "End Program"         },
  RaiseError:       { accent: "#dc2626", iconBg: "#fee2e2", iconColor: "#dc2626", label: "Raise Error"         },
  Switch:           { accent: "#0891b2", iconBg: "#e0f2fe", iconColor: "#0891b2", label: "Switch"              },
  Try:              { accent: "#0891b2", iconBg: "#e0f2fe", iconColor: "#0891b2", label: "Try"                 },
  SavePosition:     { accent: "#2563eb", iconBg: "#dbeafe", iconColor: "#2563eb", label: "Save Position"       },
  SetSpeedFactor:   { accent: "#0284c7", iconBg: "#e0f2fe", iconColor: "#0284c7", label: "Set Speed Factor"    },
  // The same block as Set Variable, once its variable is a list.
  ListOp:           { accent: "#7c3aed", iconBg: "#ede9fe", iconColor: "#7c3aed", label: "Set Variable"        },
  Prompt:           { accent: "#0f766e", iconBg: "#ccfbf1", iconColor: "#0f766e", label: "Prompt"              },
  MoveC:            { accent: "#2563eb", iconBg: "#dbeafe", iconColor: "#2563eb", label: "Move Arc"            },
  MoveJoints:       { accent: "#2563eb", iconBg: "#dbeafe", iconColor: "#2563eb", label: "Move to Joints"      },
  Unknown:          { accent: "#9ca3af", iconBg: "#f3f4f6", iconColor: "#6b7280", label: "Unknown Step"        },
};

// ── Move modifier formatting ──────────────────────────────────────────────────

/** "$home[0] · J4 45", "J1 90 · J2 250" — what a Move to Joints step moves to (expressions as written). */
export function jointsSummary(step: ProgramStep): string {
  const parts: string[] = [];
  if (step.jointsExpr?.trim()) parts.push(step.jointsExpr.trim());
  (["j1", "j2", "j3", "j4"] as const).forEach(k => {
    const expr = step.expressions?.[k];
    if (expr?.trim()) parts.push(`${k.toUpperCase()} (${expr})`);
    else if (step[k] != null) parts.push(`${k.toUpperCase()} ${step[k]}`);
  });
  return parts.length ? parts.join("  ·  ") : "current joints";
}

/** The label of a move's own motion profile. */
export function profileLabel(p: string): string {
  return p === "scurve" ? "S-curve profile" : p === "trapezoid" ? "trapezoid profile" : `${p} profile`;
}

export function fmtMoveModifiers(step: ProgramStep): string[] {
  const axes = ['X','Y','Z','RX','RY','RZ'] as const;
  function fmt(prefix: string, fieldPrefix: string): string | null {
    const hits = axes
      .map(ax => {
        const key = `${fieldPrefix}${ax}`;
        const val = step.expressions?.[key] ?? (step as any)[key];
        return val != null ? `${ax}=${val}` : null;
      })
      .filter(Boolean) as string[];
    return hits.length ? `${prefix}(${hits.join(' ')})` : null;
  }
  return [
    fmt('ToolOffset', 'toolOffset'),
    fmt('Offset',     'offset'),
    typedPosition(step) ? null : fmt('Override', 'override'),
  ].filter(Boolean) as string[];
}

/**
 * A move step's optional stop condition as one detail line:
 * `stop when  $io.Nano.Load_Cell >= 2000  → $contact  fired → $hit`, or `record when …`.
 * Null when the step has none.
 */
export function fmtMoveStop(step: ProgramStep): string | null {
  const g = step.moveStopCondition;
  if (!g) return null;
  const verb = step.moveStopMode === "record" ? "record when" : "stop when";
  const parts = [`${verb}  ${conditionGroupText(g)}`];
  if (step.moveStopPositionVariableName) parts.push(`→ $${step.moveStopPositionVariableName}`);
  if (step.moveStopFlagVariableName)     parts.push(`fired → $${step.moveStopFlagVariableName}`);
  return parts.join("  ");
}

/** SiloAction's action as display text — "Present next", "Set count 12" (count may be an expression). */
export function siloActionLabel(step: ProgramStep): string {
  const a = step.siloAction ?? "Present";
  if (a === "SetCount") return `Set count ${step.expressions?.siloCount ?? step.siloCount ?? 0}`;
  return a === "Present" ? "Present next" : a;
}

/** Short label suffix for a move step with a stop condition — "stop on condition" / "record on condition". */
export function moveStopTag(step: ProgramStep): string | null {
  if (!step.moveStopCondition) return null;
  return step.moveStopMode === "record" ? "record on condition" : "stop on condition";
}

// ── fmtSetVar (needed by stepDetail and stepLabel) ────────────────────────────

export function fmtSetVar(varName: string | undefined, expr: string | undefined): string {
  if (!varName) return "Set Variable";
  const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = expr?.match(new RegExp(`^\\$${escapeRegex(varName)}\\s*([+\\-*/])\\s*(.+)$`));
  if (!m) return `$${varName} = ${expr || "?"}`;
  const opMap: Record<string, string> = { "+": "+=", "-": "-=", "*": "×=", "/": "/=" };
  const op  = opMap[m[1]] ?? "=";
  const val = m[2].trim();
  return op === "=" ? `$${varName} = ${val || "?"}` : `$${varName} ${op} ${val || "?"}`;
}

// ── Condition formatting ──────────────────────────────────────────────────────

/** The text a condition item shows: its expression, or the legacy left/op/right rebuilt as one. */
export function conditionItemText(i: { expr?: string; left?: string; operator?: string; right?: string }): string {
  if (i.expr != null) return i.expr;
  return [i.left, i.operator, i.right].filter(s => s && s.length > 0).join(" ");
}

/** Spells out every item of a condition group joined by AND/OR (not just a count). */
export function fmtConditionFull(group: ConditionGroup | undefined): string {
  return conditionGroupText(group);
}

/** The joiner between item i-1 and item i: the item's own `join`, else the group default. */
export function effectiveJoin(group: ConditionGroup, i: number): "AND" | "OR" {
  const own = group.items?.[i]?.join;
  if (own === "AND" || own === "OR") return own;
  return group.combinator === "ANY" ? "OR" : "AND";
}

/** True when the group mixes AND and OR joiners, i.e. precedence matters to how it reads. */
export function conditionHasMixedJoins(group: ConditionGroup | undefined): boolean {
  const n = group?.items?.length ?? 0;
  if (n < 3) return false;
  const first = effectiveJoin(group!, 1);
  for (let i = 2; i < n; i++) if (effectiveJoin(group!, i) !== first) return true;
  return false;
}

/**
 * The group as text, with AND binding tighter than OR: `A and B or C` → `(A AND B) OR C`.
 * Mirrors the controller's evaluation order (an OR of AND-runs).
 */
export function conditionGroupText(group: ConditionGroup | undefined): string {
  const items = group?.items ?? [];
  if (items.length === 0) return "(no conditions)";
  const runs: string[][] = [[conditionItemText(items[0]) || "?"]];
  for (let i = 1; i < items.length; i++) {
    const t = conditionItemText(items[i]) || "?";
    if (effectiveJoin(group!, i) === "OR") runs.push([t]); else runs[runs.length - 1].push(t);
  }
  return runs
    .map(r => (runs.length > 1 && r.length > 1) ? `(${r.join("  AND  ")})` : r.join("  AND  "))
    .join("  OR  ");
}

// ── Step detail ───────────────────────────────────────────────────────────────

export function stepDetail(step: ProgramStep, grids?: Grid[], stacks?: RobotStack[], points?: Point[], variables?: ProgramVariable[]): string | null {
  switch (step.type) {
    case "MoveL":
    case "MoveJ": {
      const target = step.gridPoint ? "grid point"
        : step.stackPoint ? "stack point"
        : step.varPointName ? `$${step.varPointName}[${step.varPointIndex ?? "0"}]`
        : step.pointNameExpr ? step.pointNameExpr
        : movePointName(step, points, "current pos");
      const lines = [`→ ${target}`];
      const spd = step.expressions?.speed ?? (step.speed != null ? `${step.speed} mm/s` : null);
      if (spd) lines.push(spd);
      const acc = step.expressions?.accel ?? (step.accel != null ? `${step.accel} mm/s²` : null);
      const dec = step.expressions?.decel ?? (step.decel != null ? `${step.decel} mm/s²` : null);
      if (acc) lines.push(`accel ${acc}`);
      if (dec) lines.push(`decel ${dec}`);
      if (step.localName) lines.push(`local: ${step.localName}`);
      if (step.motionProfile) lines.push(profileLabel(step.motionProfile));
      if (step.type === "MoveL" && step.blend)
        lines.push(step.blendRadius != null ? `blend ${step.blendRadius} mm` : "blend on");
      lines.push(...fmtMoveModifiers(step));
      const stopLine = fmtMoveStop(step);
      if (stopLine) lines.push(stopLine);
      return lines.join('\n');
    }
    case "JumpL":
    case "JumpJ": {
      const target = step.gridPoint ? "grid point"
        : step.stackPoint ? "stack point"
        : step.varPointName ? `$${step.varPointName}[${step.varPointIndex ?? "0"}]`
        : step.pointNameExpr ? step.pointNameExpr
        : movePointName(step, points, "current pos");
      const lines = [`→ ${target}`];
      if (step.jumpZStart != null || step.jumpZEnd != null) {
        const s = step.jumpZStart != null ? `start ${step.jumpZStart}` : null;
        const e = step.jumpZEnd   != null ? `end ${step.jumpZEnd}`     : null;
        lines.push(`Jump height  ${[s, e].filter(Boolean).join("  ·  ")}`);
      } else if (step.jumpZ != null) {
        lines.push(`Jump height ${step.jumpZ} mm`);
      }
      if (step.speed != null) lines.push(`${step.speed} mm/s`);
      if (step.accel != null) lines.push(`accel ${step.accel} mm/s²`);
      if (step.decel != null) lines.push(`decel ${step.decel} mm/s²`);
      if (step.localName) lines.push(`local: ${step.localName}`);
      if (step.type === "JumpL" && step.blend)
        lines.push(step.blendRadius != null ? `blend ${step.blendRadius} mm` : "blend on");
      lines.push(...fmtMoveModifiers(step));
      const stopLine = fmtMoveStop(step);
      if (stopLine) lines.push(stopLine);
      return lines.join('\n');
    }
    case "SetOutput": {
      const card  = step.outputCard ?? "stb";
      const num   = step.outputNumber ?? 1;
      const val   = step.outputValue ? "ON" : "OFF";
      const label = card === "relay" ? `Relay ${num}  →  ${val}`
                  : card === "io"  ? `IO · Pin ${num}  →  ${val}`
                  :                    `STB · Output ${num}  →  ${val}`;
      const lines = [label];
      if (step.pulseMs && step.pulseMs > 0) lines.push(`Pulse  ${step.pulseMs} ms${step.pulseBlocking ? "  (blocking)" : ""}`);
      return lines.join('\n');
    }
    case "Tare":
      return `Tare Load Cell${step.loadCellPin != null ? `\nPin ${step.loadCellPin}` : ""}`;
    case "ReadLoadCell":
      return `Read Load Cell  →  $${step.variableName ?? "?"}${step.loadCellUnit ? `\nunit: ${step.loadCellUnit}` : ""}`;
    case "StartRecording":
      return `Start Recording  →  $${step.recordVariableName ?? "?"}${step.recordValueExpr
        ? `\n${step.recordValueExpr}  every ${step.expressions?.recordIntervalMs ?? step.recordIntervalMs ?? 100} ms`
        : step.loadCellPin != null ? `\nPin ${step.loadCellPin}` : ""}`;
    case "StopRecording":
      return `Stop Recording${step.loadCellPin != null ? `\nPin ${step.loadCellPin}` : step.recordVariableName ? `\n$${step.recordVariableName}` : "\nEvery recording"}`;
    case "ExportData": {
      const lines = [`Export ${(step.exportFormat ?? "csv").toUpperCase()}  →  ${step.exportPath ?? "?"}`];
      const n = (step.exportColumns ?? []).length;
      if (n) lines.push(`${n} column${n === 1 ? "" : "s"}`);
      return lines.join('\n');
    }
    case "Wait": {
      if (step.waitMode === 'condition') {
        const lines = [`until  ${fmtConditionFull(step.waitCondition)}`];
        const parts: string[] = [];
        if (step.waitTimeoutMs) parts.push(`max ${step.waitTimeoutMs} ms`);
        if (step.waitTimeoutVariableName) parts.push(`timeout → $${step.waitTimeoutVariableName}`);
        if (parts.length) lines.push(parts.join("  ·  "));
        return lines.join("\n");
      }
      const waitExpr = step.expressions?.waitMs;
      return waitExpr ?? `${step.waitMs ?? 0} ms`;
    }
    case "Loop": {
      if (step.loopMode === 'forEach') {
        const parts: string[] = [`$${step.forEachVariableName ?? "?"}`];
        if (step.forEachValueVariableName) parts.push(`value → $${step.forEachValueVariableName}`);
        if (step.forEachIndexVariableName) parts.push(`index → $${step.forEachIndexVariableName}`);
        return parts.join("  ·  ");
      }
      if (step.loopMode === 'while') {
        const g = step.loopWhileCondition;
        if (!g || (g.items ?? []).length === 0) return "Exits when condition is false";
        return `while  ${fmtConditionFull(g)}`;
      }
      const loopExpr = step.expressions?.loopCount;
      const countStr = `×${loopExpr ?? (step.loopCount === 0 ? "∞" : (step.loopCount ?? 1))}`;
      return step.forEachIndexVariableName ? `${countStr}  ·  index → $${step.forEachIndexVariableName}` : countStr;
    }
    case "StatusUpdate":
      return step.statusMessage || null;
    case "CallRoutine":
      return step.routineName ? `→ ${step.routineName}` : null;
    case "RunVision": {
      const lines: string[] = [];
      if (step.visionProgramName) lines.push(`→ ${step.visionProgramName}`);
      if (step.passVariable) lines.push(`pass → $${step.passVariable}`);
      const outs = (step.toolOutputs ?? []).filter(o => o.toolId && o.variable);
      if (outs.length === 1) lines.push(`${outs[0].value} → $${outs[0].variable}`);
      else if (outs.length > 1) lines.push(`${outs.length} outputs → variables`);
      return lines.length ? lines.join("\n") : null;
    }
    case "SaveImage":
      return step.saveImagePath ? step.saveImagePath : null;
    case "SetSpeedL":
    case "SetSpeedJ": {
      const lines: string[] = [];
      const speedStr = step.expressions?.speed ?? (step.speed != null ? `${step.speed} mm/s` : null);
      const accelStr = step.expressions?.accel ?? (step.accel != null ? `${step.accel} mm/s²` : null);
      const decelStr = step.expressions?.decel ?? (step.decel != null ? `${step.decel} mm/s²` : null);
      if (speedStr) lines.push(`Speed  ${speedStr}`);
      if (accelStr) lines.push(`Accel  ${accelStr}`);
      if (decelStr) lines.push(`Decel  ${decelStr}`);
      return lines.length ? lines.join("\n") : null;
    }
    case "SetBlendRadius":
      return `${step.blendRadius ?? 0} mm`;
    case "SetVariable":
      return step.variableName ? fmtSetVar(step.variableName, step.variableExpr) : null;
    case "Label":
      return step.labelName ? `⬤ ${step.labelName}` : null;
    case "GoToLabel":
      return step.labelName ? `↩ ${step.labelName}` : null;
    case "IfCondition":
      // Conditions are shown on the IF / ELSE-IF branch cards in the body below,
      // so don't repeat them in the card header.
      return null;
    case "SetTool":
      return step.toolName  ? `→ ${step.toolName}`  : "→ None";
    case "SetLocal":
      return step.localName ? `→ ${step.localName}` : "→ None";
    case "ClearLocal":
      return null;
    case "RunHoming":
      return "Runs the full homing sequence";
    case "SetJointPosition": {
      const names = ["J1/X", "Horizontal/Y", "Vertical/Z", "J4/RZ"];
      const jn = names[step.jointIndex ?? 0] ?? `#${step.jointIndex ?? 0}`;
      const v  = step.expressions?.jointValue ?? `${step.jointValue ?? 0}`;
      return `${jn} = ${v}`;
    }
    case "AuxMove": {
      const unit   = step.auxUnit ?? "steps";
      const amount = step.auxUnit && step.auxDistance != null ? `${step.auxDistance} ${unit}`
        : step.auxSteps != null ? `${step.auxSteps} steps`
        : null;
      const parts: string[] = [];
      if (amount) parts.push(amount);
      parts.push(step.auxAbsolute ? "absolute" : "relative");
      if (step.auxVelocity != null) parts.push(`${step.auxVelocity} ${unit}/s`);
      if (step.auxWaitForDone === false) parts.push("no wait");
      const stopLine = fmtMoveStop(step);
      return stopLine ? `${parts.join("  ·  ")}\n${stopLine}` : parts.join("  ·  ");
    }
    case "AuxContinuous":
      return `Axis ${step.auxAxisIndex ?? 0}  ·  ${step.auxVelocity ?? 800} steps/s  (continuous)`;
    case "AuxStop":
      return step.auxImmediate ? "Immediate halt" : "Controlled stop";
    case "AuxEnable":
      return step.auxEnable === false ? "Disable motor drivers" : "Enable motor drivers";
    case "GripperAction": {
      const ga = step.gripperAction ?? "Open";
      const line = ga === "GripTo" ? `Gripper · grip to ${step.gripTargetMm ?? "?"} mm` : `Gripper · ${ga}`;
      const stopLine = fmtMoveStop(step);
      return stopLine ? `${line}\n${stopLine}` : line;
    }
    case "ConveyorAction": {
      const a = step.conveyorAction ?? "RunForward";
      const label = a === "RunForward" ? "Run Forward" : a === "RunReverse" ? "Run Reverse" : "Stop";
      return `Conveyor · ${label}`;
    }
    case "RotaryIndex": {
      const dir = (step.rotaryDirection ?? 1) < 0 ? "−" : "+";
      return `Index ${dir}  ·  ×${step.rotaryCount ?? 1}`;
    }
    case "SiloAction":
      return `Silo · ${siloActionLabel(step)}`;
    case "ConveyorTrack": {
      if (step.trackWait === false) return "Track a part already in the window";
      return step.trackTimeoutMs ? `Wait for a part · ${step.trackTimeoutMs} ms max` : "Wait for a part";
    }
    case "ConveyorEndTracking":
      return step.conveyorRelease ? "Count the part as released" : "Count the part as picked";
    case "ConveyorAddPart":
      return `Part at X ${step.expressions?.partOffsetMm ?? `${step.partOffsetMm ?? 0} mm`}`;
    case "ConveyorClearQueue":
      return "Drop every queued part";
    case "StartBackground":
      return step.backgroundProgramName ? `→ ${step.backgroundProgramName}` : null;
    case "StopBackground":
      return step.backgroundProgramName ? `→ ${step.backgroundProgramName}` : null;
    case "WaitForBackground":
      return step.backgroundProgramName ? `→ ${step.backgroundProgramName}` : null;
    case "StopwatchControl": {
      const action = step.stopwatchAction ?? "Start";
      return step.stopwatchVariableName ? `${action}  ·  $${step.stopwatchVariableName}` : action;
    }
    case "ThreadMove": {
      const parts: string[] = [];
      if (step.threadDistance != null) parts.push(`${step.threadDistance} mm`);
      if (step.threadPitch != null) {
        const preset = THREAD_PRESETS.find(p => Math.abs(p.pitch - step.threadPitch!) < 0.001);
        parts.push(preset ? preset.label : `${step.threadPitch} mm/rev`);
      }
      if (step.threadPeck) {
        const retract = step.threadPeckRetract != null ? ` / ${step.threadPeckRetract} up` : ' full';
        parts.push(`peck ${step.threadPeckDepth ?? '?'} mm${retract}`);
      }
      if (step.threadReverseOut !== false) {
        parts.push(step.threadExitHeight ? `exit +${step.threadExitHeight} mm` : 'reverse out');
      }
      return parts.length ? parts.join('  ·  ') : null;
    }
    case "CncProgram": {
      const spec = step.cncSpec;
      if (spec) {
        // Multi-row breakdown — StepRow renders each \n-separated line as a row.
        const ex = spec.expressions ?? {};
        const v = (key: string, num: number | null | undefined): string | undefined =>
          ex[key] ?? (num != null ? String(num) : undefined);
        const lines: string[] = [];

        const h = spec.holes?.length ?? 0;
        const c = spec.paths?.length ?? 0;
        const head: string[] = [];
        if (h > 0) head.push(`${h} hole${h !== 1 ? 's' : ''}`);
        if (c > 0) head.push(`${c} contour${c !== 1 ? 's' : ''}`);
        lines.push(head.length > 0 ? head.join(' · ') : 'empty');

        if (spec.file) lines.push(spec.file);

        const z: string[] = [`safe Z ${v('safeZ', spec.safeZ)}`];
        if (c > 0) z.push(`active Z ${v('activeZ', spec.activeZ ?? 0)}`);
        lines.push(z.join(' · '));

        if (c > 0) {
          const spd: string[] = [];
          const a = v('activeSpeed', spec.activeSpeed);
          const t = v('travelSpeed', spec.travelSpeed);
          if (a) spd.push(`active ${a} mm/s`);
          if (t) spd.push(`travel ${t} mm/s`);
          if (spd.length > 0) lines.push(spd.join(' · '));

          const pts = (spec.paths ?? []).reduce((n, p) => n + Math.floor((p?.length ?? 0) / 2), 0);
          const path: string[] = [`${pts} pts`];
          const br = v('blendRadius', spec.blendRadius);
          if (br && br !== '0') path.push(`blend ${br} mm`);
          if (spec.offsetMode && spec.offsetMode !== 'none')
            path.push(`${spec.offsetMode} offset ${spec.offsetDistance ?? 0} mm`);
          lines.push(path.join(' · '));

          if (spec.originMode === 'current') {
            const nudge = (spec.offsetX || spec.offsetY) ? ` +(${spec.offsetX ?? 0}, ${spec.offsetY ?? 0})` : '';
            lines.push(`origin: robot position${nudge}`);
          } else {
            const sc = spec.scale != null && spec.scale !== 1 ? ` · ×${spec.scale}` : '';
            lines.push(`origin (${spec.offsetX ?? 0}, ${spec.offsetY ?? 0})${sc}`);
          }
        }

        if (h > 0) {
          const drill = spec.holeOp === 'drill';
          const th: string[] = [drill ? 'drill' : 'thread'];
          const depth = v('holeDepth', spec.holeDepth);
          if (depth) th.push(`depth ${depth} mm`);
          if (!drill) {
            if (ex.threadPitch) {
              th.push(`pitch ${ex.threadPitch}`);
            } else if (spec.threadPitch != null) {
              const preset = THREAD_PRESETS.find(p => Math.abs(p.pitch - spec.threadPitch!) < 0.001);
              th.push(preset ? preset.label : `${spec.threadPitch} mm/rev`);
            }
          }
          if (spec.holePeck) th.push(`peck ${v('holePeckDepth', spec.holePeckDepth) ?? ''} mm`);
          if (!drill && spec.threadReverseOut) th.push('rev out');
          lines.push(th.join(' · '));
        }

        return lines.join('\n');
      }

      // Legacy blocks with baked steps
      const parts: string[] = [];
      const inner = step.cncProgramSteps ?? [];
      const threads  = inner.filter(s => s.type === "ThreadMove").length;
      const contours = inner.filter(s => s.name?.startsWith("Contour")).length;
      if (threads > 0)       parts.push(`${threads} hole${threads !== 1 ? 's' : ''}`);
      else if (contours > 0) parts.push(`${contours} contour${contours !== 1 ? 's' : ''}`, `${inner.length} steps`);
      else if (inner.length) parts.push(`${inner.length} steps`);
      else                   parts.push('empty');
      if (step.cncSafeZ != null) parts.push(`safe Z ${step.cncSafeZ} mm`);
      return parts.join('  ·  ');
    }
    case "GcodeProgram": {
      const zero = step.gcodeZero === "current" ? "zero where the tool is"
        : step.gcodeZero === "robot" ? "robot zero"
        : step.localName ? `zero at ${step.localName}` : "zero at the active local frame";
      const axis = step.gcodeAxis === "tool" ? " · A turns the tool" : step.gcodeAxis === "joint4" ? " · A is joint 4" : step.gcodeAxis === "aux" ? " · A is an auxiliary axis" : "";
      if (step.gcodeFile || !step.gcodeText) return zero + axis;
      const lines = step.gcodeText.split("\n").filter(l => l.trim() !== "").length;
      return `${lines} line${lines !== 1 ? "s" : ""} · ${zero}${axis}`;
    }
    case "HttpRequest": {
      const lines: string[] = [];
      if (step.jsonUrl) lines.push(step.jsonUrl);
      const out = step.jsonOutbound?.length ?? 0;
      const inc = step.jsonInbound?.length ?? 0;
      if (out > 0) lines.push(`${out} field${out !== 1 ? "s" : ""} outbound`);
      if (inc > 0) lines.push(`${inc} variable${inc !== 1 ? "s" : ""} inbound`);
      lines.push(step.jsonWaitForResponse === false ? "fire & continue" : "waits for response");
      return lines.join("\n");
    }

    case "CaptureImage": {
      const varName = step.captureImageVariableName;
      const cam = step.captureImageCameraId;
      const lines: string[] = [];
      if (varName) lines.push(`→ $${varName}`);
      if (cam) lines.push(`camera: ${cam}`);
      return lines.length ? lines.join("\n") : null;
    }
    case "HttpReceive": {
      const lines: string[] = [];
      if (step.httpReceiveName) lines.push(`webhook: ${step.httpReceiveName}`);
      const inc = step.httpReceiveInbound?.length ?? 0;
      if (inc > 0) lines.push(`${inc} variable${inc !== 1 ? "s" : ""} inbound`);
      const timeout = step.httpReceiveTimeoutMs;
      if (timeout != null) lines.push(`timeout: ${timeout / 1000}s`);
      return lines.length ? lines.join("\n") : null;
    }
    case "SerialCommand": {
      const lines: string[] = [];
      if (step.serialDeviceName) lines.push(step.serialDeviceName);
      lines.push(step.serialCommandId ? "saved command" : (step.serialText?.trim() ? `"${step.serialText.trim()}"` : "(no command)"));
      if (step.serialExpectReply) {
        lines.push(step.serialResultVariable ? `reply → $${step.serialResultVariable}` : "waits for reply");
      }
      return lines.join("\n");
    }
    case "Plugin": {
      const c = findPluginStep(step.pluginId, step.pluginStepId);
      const lines = [pluginStepTitle(step)];
      const params = paramsSummary(step, c);
      if (params) lines.push(params);
      const outs = outputsSummary(step);
      if (outs) lines.push(outs);
      return lines.join("\n");
    }
    case "Unknown":
      return step.unknownStepType
        ? `Original type: "${step.unknownStepType}" — delete this step to fix the program`
        : "Unrecognized step — delete this step to fix the program";
    // Program editor v2 — the catalog's summary template, with a plain line where it is empty.
    case "LoopControl":
      return step.loopControl === "continue" ? "Skips the rest of this pass" : "Leaves the enclosing loop";
    case "Return":
      return "Back to the caller (ends a main program)";
    case "EndProgram":
      return step.statusMessage ? `"${step.statusMessage}"` : "Finishes the program here";
    case "RaiseError":
      return `${step.errorCode || "userError"}: ${step.errorMessage || "(no message)"}`;
    case "Switch":
      return step.switchExpr?.trim() ? `on ${step.switchExpr}` : "No value set";
    case "Try": {
      const parts: string[] = [];
      if (step.tryRetries) parts.push(`retry ×${step.tryRetries}${step.tryRetryDelayMs ? ` every ${step.tryRetryDelayMs} ms` : ""}`);
      parts.push(step.catchCodes?.length ? `catches ${step.catchCodes.join(", ")}` : "catches any runtime error");
      if (step.errorVariableName) parts.push(`message → $${step.errorVariableName}`);
      return parts.join("  ·  ");
    }
    case "MoveJoints": {
      const lines = [`→ ${jointsSummary(step)}`];
      const spd = step.expressions?.speed ?? (step.speed != null ? `${step.speed} °/s · mm/s` : null);
      if (spd) lines.push(spd);
      if (step.motionProfile) lines.push(profileLabel(step.motionProfile));
      const stopLine = fmtMoveStop(step);
      if (stopLine) lines.push(stopLine);
      return lines.join("\n");
    }
    case "MoveC": {
      const via = step.viaPointNameExpr || step.viaPointName || "?";
      const lines = [`→ ${movePointName(step, points, "?")}  via ${via}`];
      const spd = step.expressions?.speed ?? (step.speed != null ? `${step.speed} mm/s` : null);
      if (spd) lines.push(spd);
      lines.push(...fmtMoveModifiers(step));
      return lines.join("\n");
    }
    case "Prompt": {
      const lines = [step.promptMessage ? `"${step.promptMessage}"` : "(no message)"];
      const buttons = (step.promptButtons ?? []).filter(Boolean);
      const extra: string[] = [];
      if (buttons.length) extra.push(buttons.join(" / "));
      if (step.promptInput && step.promptInput !== "none") extra.push(`${step.promptInput} input`);
      if (step.promptTimeoutMs) extra.push(`timeout ${step.promptTimeoutMs} ms`);
      if (extra.length) lines.push(extra.join("  ·  "));
      return lines.join("\n");
    }
    case "SavePosition":
      return savePositionSummary(step, movePointName(step, points, "no point chosen"));
    case "Note":
      return step.comment ?? null;
    case "ListOp": {
      if (step.listValueExpr && !Object.keys(step.listFields ?? {}).length) {
        const list = `$${step.variableName ?? "?"}`, at = step.expressions?.listIndex ?? step.listIndex ?? 0;
        if (step.listAction === "append") return `${list}.append(${step.listValueExpr})`;
        if (step.listAction === "insert") return `${list}.insert(${at}, ${step.listValueExpr})`;
        if (step.listAction === "set")    return `${list}[${at}] = ${step.listValueExpr}`;
      }
      const fields = Object.entries(step.listFields ?? {}).map(([k, v]) => `${k} ${v}`).join(", ");
      if (step.listAction !== "set" || !fields) return catalogSummary(step, points);
      // `$pick = (x=260, y=0)` sets a point variable; on a list the element is named.
      const isPoint = variables?.some(v => v.isPoint && v.name === step.variableName);
      const element = isPoint ? "" : `[${step.expressions?.listIndex ?? step.listIndex ?? 0}]`;
      return `$${step.variableName ?? "?"}${element} = ${fields}`;
    }
    default:
      return catalogSummary(step, points);
  }
}

// ── Plugin step title ─────────────────────────────────────────────────────────

/**
 * `<plugin name> · <step label>` from the cached contributions, falling back to the
 * raw ids while they load or when the plugin is no longer installed.
 */
/** A SerialCommand step's target: a saved command, or a short preview of the raw text. */
export function serialStepTarget(step: ProgramStep): string {
  if (step.serialCommandId) return "saved command";
  const t = (step.serialText ?? "").trim();
  if (!t) return "(no command)";
  return t.length > 24 ? `"${t.slice(0, 24)}…"` : `"${t}"`;
}

export function pluginStepTitle(step: ProgramStep): string {
  const c = findPluginStep(step.pluginId, step.pluginStepId);
  const plugin = c?.pluginName || pluginDisplayName(step.pluginId);
  const label  = c?.step.label || step.pluginStepId || "?";
  return `${plugin} · ${label}`;
}

// ── Step type list, map, and categories ───────────────────────────────────────

export const STEP_TYPES: { type: StepType; label: string; desc: string }[] = [
  { type: "MoveL",        label: "Move Linear",   desc: "Move to a saved point in a straight line" },
  { type: "MoveJ",        label: "Move Joint",    desc: "Move to a saved point via joint interpolation" },
  { type: "ThreadMove",   label: "Thread Move",   desc: "Move the tool in Z while rotating RZ to follow a thread — set distance and pitch" },
  { type: "JumpL",        label: "Jump Linear",   desc: "Lift, move linearly over the target, then lower — avoids obstacles" },
  { type: "JumpJ",        label: "Jump Joint",    desc: "Lift, move via joint interpolation over the target, then lower — avoids obstacles" },
  { type: "SetOutput",    label: "Set Output",    desc: "Turn a digital output ON or OFF" },
  { type: "Tare",         label: "Tare Load Cell", desc: "Zero a load cell (set its current reading to 0)" },
  { type: "ReadLoadCell", label: "Read Load Cell", desc: "Read a load cell's weight into a variable" },
  { type: "StartRecording", label: "Start Recording", desc: "Add a value to a list at an interval, while the program goes on" },
  { type: "StopRecording", label: "Stop Recording", desc: "Stop a recording" },
  { type: "ExportData", label: "Export Data", desc: "Write variables to a CSV or JSON file (configurable columns; $variable / $time_ms in the path)" },
  { type: "Wait",         label: "Wait",          desc: "Pause execution for a set duration" },
  { type: "Loop",         label: "Loop",          desc: "Repeat a block of steps N times" },
  { type: "StatusUpdate", label: "Status Update", desc: "Publish a message, warning, or error to the monitor" },
  { type: "CallRoutine",  label: "Call Routine",  desc: "Run a saved routine inline then continue" },
  { type: "SetSpeedL",    label: "Set Speed (Linear)", desc: "Update the linear move speed, accel and decel" },
  { type: "SetSpeedJ",    label: "Set Speed (Joint)",  desc: "Update the joint move speed, accel and decel" },
  { type: "SetBlendRadius", label: "Set Blend Radius", desc: "Set the default corner blend radius for subsequent blended MoveL steps" },
  { type: "SetVariable",  label: "Set Variable",       desc: "Set a variable, or append, insert, sort or clear a list" },
  { type: "PauseProgram", label: "Pause Program",      desc: "Stop the program — operator can Continue or Exit from the monitor" },
  { type: "Label",        label: "Label",              desc: "Mark a named point in the program that GoToLabel can jump back to" },
  { type: "GoToLabel",    label: "Go To Label",        desc: "Jump to a Label anywhere in the program (forward, backward, or across scopes)" },
  { type: "IfCondition",  label: "If Condition",  desc: "Branch execution based on IO state, sensor values, or variable expressions" },
  { type: "SetTool",      label: "Set Tool",      desc: "Change the active tool TCP offset used for subsequent move steps" },
  { type: "SetLocal",     label: "Set Local",     desc: "Activate a local coordinate frame — all subsequent moves are offset by this local" },
  { type: "ClearLocal",   label: "Clear Local",   desc: "Deactivate the current local coordinate frame and return to world origin" },
  { type: "RunHoming",    label: "Run Homing",    desc: "Run the full homing sequence and wait for it to complete before continuing" },
  { type: "SetJointPosition", label: "Set Joint Position", desc: "Manually home one joint — declare its value (deg/mm) with no motion; use 0 to zero it. Value can be an expression" },
  { type: "AuxMove",       label: "Aux Move",           desc: "Move an aux stepper axis a fixed number of steps with trapezoidal acceleration" },
  { type: "AuxContinuous", label: "Aux Continuous Run", desc: "Start an aux axis running continuously (e.g. conveyor belt) until an AuxStop step" },
  { type: "AuxStop",       label: "Aux Stop",           desc: "Stop all aux axis motion — controlled ramp-down or immediate hard stop" },
  { type: "AuxEnable",     label: "Aux Motor Enable",   desc: "Enable or disable the stepper motor drivers on an aux IO card" },
  { type: "GripperAction", label: "Gripper",            desc: "Open, close, or grip to a set jaw gap — with optional per-step speed and accel overrides" },
  { type: "ConveyorAction",label: "Conveyor",           desc: "Run a conveyor axis forward or reverse, or stop it — speed comes from the axis settings" },
  { type: "RotaryIndex",   label: "Rotary Index",       desc: "Index a rotary table axis by a number of steps in a direction — distance and speed come from the axis settings" },
  { type: "SiloAction",    label: "Silo",               desc: "Home a silo lift, present its next part at the rim, refill it, or set its part count" },
  { type: "ConveyorTrack",       label: "Conveyor Track",        desc: "Start following the oldest part in a conveyor's pick window — later moves ride along with the part" },
  { type: "ConveyorEndTracking", label: "Conveyor End Tracking", desc: "Stop following the tracked part and count it as picked (or released)" },
  { type: "ConveyorAddPart",     label: "Conveyor Add Part",     desc: "Add a part to a conveyor's queue at a given position along the belt — e.g. from a vision result" },
  { type: "ConveyorClearQueue",  label: "Conveyor Clear Queue",  desc: "Drop every part queued on a conveyor" },
  { type: "RunVision",        label: "Run Vision",            desc: "Trigger a vision program, wait for one inspection result, then continue" },
  { type: "StartBackground",  label: "Start Background",      desc: "Start a background program running in parallel with this one" },
  { type: "StopBackground",   label: "Stop Background",       desc: "Stop a named background program" },
  { type: "WaitForBackground",label: "Wait for Background",   desc: "Block until a named background program finishes" },
  { type: "StopwatchControl", label: "Stopwatch",             desc: "Start, stop, or reset a stopwatch variable — value holds elapsed milliseconds" },
  { type: "SaveImage",        label: "Save Image",             desc: "Capture a camera snapshot and save to a file path — supports $variable interpolation including $time_ms" },
  { type: "CncProgram",      label: "CNC Program",            desc: "Generate a toolpath from a DXF or SVG file — thread selected holes, or follow contours as continuous blended moves" },
  { type: "GcodeProgram",    label: "G-code Program",         desc: "Run a G-code file, or a few lines typed into the step, with its zero where you choose" },
  { type: "HttpRequest",   label: "HTTP Request",           desc: "POST a JSON payload to a server and optionally load values from the response back into program variables" },
  { type: "CaptureImage",   label: "Capture Image",          desc: "Grab the current camera frame and store it as a base64 image in a program variable — use with HTTP Request to send it to a server" },
  { type: "HttpReceive",    label: "HTTP Receive",           desc: "Wait for an incoming HTTP POST to a named webhook endpoint — other robots or servers can trigger this step by POSTing to /webhook/{name}" },
  { type: "SerialCommand",  label: "Send Serial Command",    desc: "Send a saved or raw command to a serial device, optionally waiting for a reply line and storing it in a variable" },
  // Program editor v2 (labels/descriptions mirror the controller's step catalog)
  { type: "MoveC",          label: "Move Arc",               desc: "Move along a circular arc through a via point to the end target" },
  { type: "MoveJoints",     label: "Move to Joints",         desc: "Move to explicit joint values by joint interpolation (no Cartesian target)" },
  { type: "SavePosition",   label: "Save Position",          desc: "Save the robot's current position to a saved point" },
  { type: "SetSpeedFactor", label: "Set Speed Factor",       desc: "Scale this program's move speeds by a percentage" },
  { type: "Switch",         label: "Switch",                 desc: "Run the case whose value equals an expression" },
  { type: "LoopControl",    label: "Break / Next",           desc: "Leave the enclosing loop, or skip to its next iteration" },
  { type: "Try",            label: "Try",                    desc: "Run steps; on a runtime error retry them or run the catch steps" },
  { type: "RaiseError",     label: "Raise Error",            desc: "Fail with a message — caught by an enclosing Try, otherwise ends the program" },
  { type: "Return",         label: "Return",                 desc: "Leave the routine (or end the program)" },
  { type: "EndProgram",     label: "End Program",            desc: "Finish the program now, from anywhere" },
  { type: "Note",           label: "Note",                   desc: "A note or section header — not executed" },
  { type: "ListOp",         label: "Set Variable",                 desc: "Append, insert, remove, set, sort or copy list elements" },
  { type: "Prompt",         label: "Prompt",                 desc: "Ask the operator: show a message with buttons and an optional input" },
];

export const STEP_TYPE_MAP = Object.fromEntries(STEP_TYPES.map(s => [s.type, s])) as Record<string, typeof STEP_TYPES[0]>;

export const BACKGROUND_RESTRICTED: Set<StepType> = new Set([
  "MoveL", "MoveJ", "JumpL", "JumpJ", "ThreadMove", "CncProgram", "GcodeProgram", "MoveC", "MoveJoints",
  "SetTool", "SetSpeedL", "SetSpeedJ", "SetSpeedFactor", "SetLocal", "ClearLocal", "RunHoming", "SetJointPosition",
  "ConveyorTrack", "ConveyorEndTracking",
]);

/**
 * Block categories — the top level of the step picker's navigation.
 *
 * Purely presentational grouping metadata: every StepType keeps its own
 * semantics, config modal and insertion behavior. The categories exist so the
 * ~36 block types can be scanned in eight labelled groups instead of one long
 * list, and so a step row can carry a subtle colour cue for its family.
 *
 * Tints come from kit tokens where a family exists. Two shades have no token:
 * sky (#0284c7 — the established "speed/blend" shade in STEP_THEME) and teal
 * (#0f766e — the established HTTP shade). Both are kept literal on purpose.
 */
export type StepCategoryKey =
  | "motion" | "motionSettings" | "flow" | "variables"
  | "io" | "vision" | "background" | "comms" | "plugins";

export type StepCategory = {
  key: StepCategoryKey;
  label: string;
  /** One sentence describing what the blocks in this group do. */
  desc: string;
  /** Category tint: [foreground, soft background]. */
  color: string;
  soft: string;
  icon: LucideIcon;
  types: StepType[];
};

export const STEP_CATEGORIES: StepCategory[] = [
  {
    key: "motion", label: "Motion", icon: Move3d,
    desc: "Send the robot somewhere — points, jumps, threads and homing.",
    color: colors.accent, soft: colors.accentSoft,
    types: ["MoveL", "MoveJ", "MoveJoints", "JumpL", "JumpJ", "MoveC", "ThreadMove", "RunHoming", "SetJointPosition", "CncProgram", "GcodeProgram", "SavePosition"],
  },
  {
    key: "motionSettings", label: "Motion Settings", icon: SlidersHorizontal,
    desc: "Change how later moves behave: speed, blending, tool and frame.",
    color: "#0284c7", soft: "#e0f2fe",
    types: ["SetSpeedL", "SetSpeedJ", "SetBlendRadius", "SetSpeedFactor", "SetTool", "SetLocal", "ClearLocal"],
  },
  {
    key: "flow", label: "Logic & Flow", icon: GitBranch,
    desc: "Decide what runs next — branches, loops, jumps and pauses.",
    color: accents.purple, soft: accents.purpleSoft,
    types: ["IfCondition", "Switch", "Loop", "LoopControl", "Try", "RaiseError", "CallRoutine", "Return", "Label", "GoToLabel", "PauseProgram", "EndProgram", "Note"],
  },
  {
    key: "variables", label: "Variables & Timing", icon: Hash,
    desc: "Store values, count time, and wait before continuing.",
    color: colors.warning, soft: colors.warningSoft,
    types: ["SetVariable", "ListOp", "StopwatchControl", "Wait"],
  },
  {
    key: "io", label: "I/O & Aux Axes", icon: Zap,
    desc: "Drive digital outputs and auxiliary stepper axes.",
    color: accents.orange, soft: accents.orangeSoft,
    types: ["SetOutput", "Tare", "ReadLoadCell", "StartRecording", "StopRecording", "ExportData", "AuxMove", "AuxContinuous", "AuxStop", "AuxEnable", "GripperAction", "ConveyorAction", "RotaryIndex", "SiloAction", "ConveyorTrack", "ConveyorEndTracking", "ConveyorAddPart", "ConveyorClearQueue"],
  },
  {
    key: "vision", label: "Vision", icon: ScanSearch,
    desc: "Run camera inspections and capture or save images.",
    color: accents.cyan, soft: accents.cyanSoft,
    types: ["RunVision", "CaptureImage", "SaveImage"],
  },
  {
    key: "background", label: "Background", icon: Layers,
    desc: "Start, stop and wait on programs running in parallel.",
    color: colors.success, soft: colors.successSoft,
    types: ["StartBackground", "StopBackground", "WaitForBackground"],
  },
  {
    key: "comms", label: "Communication", icon: Radio,
    desc: "Talk to the operator and to other machines over HTTP.",
    color: "#0f766e", soft: "#f0fdfa",
    types: ["Prompt", "HttpRequest", "HttpReceive", "SerialCommand", "StatusUpdate"],
  },
];

/**
 * Plugin-contributed blocks. Not in STEP_CATEGORIES: its tiles are one per
 * (plugin, step) from GetPluginContributions, so the picker renders it from that
 * list and hides it when no plugin is installed.
 */
export const PLUGIN_CATEGORY: StepCategory = {
  key: "plugins", label: "Plugins", icon: Plug,
  desc: "Steps provided by installed plugins.",
  color: colors.surfaceDark, soft: colors.background,
  types: ["Plugin"],
};

/** What the step picker offers: a List step is made with Set Variable, by choosing a list. */
const NOT_OFFERED = new Set<StepType>(["ListOp"]);
export const PICKER_CATEGORIES: StepCategory[] = STEP_CATEGORIES.map(c => ({ ...c, types: c.types.filter(t => !NOT_OFFERED.has(t)) }));
export const PICKER_STEP_TYPES = STEP_TYPES.filter(s => !NOT_OFFERED.has(s.type));

/** The category a step type belongs to (undefined only for Unknown steps). */
export const STEP_CATEGORY_OF: Partial<Record<StepType, StepCategory>> =
  Object.fromEntries(
    [...STEP_CATEGORIES, PLUGIN_CATEGORY].flatMap(cat => cat.types.map(t => [t, cat] as const))
  ) as Partial<Record<StepType, StepCategory>>;

/** Category for a step type, falling back to a neutral "Other" family. */
export const OTHER_CATEGORY: StepCategory = {
  key: "flow", label: "Other", desc: "Unrecognised blocks.", icon: HelpCircle,
  color: colors.textMuted, soft: colors.surfaceMuted, types: [],
};

export function categoryForStep(type: StepType): StepCategory {
  return STEP_CATEGORY_OF[type] ?? OTHER_CATEGORY;
}

// ── Insert target ─────────────────────────────────────────────────────────────

export type InsertTarget =
  | { mode: "append" }
  | { mode: "insert"; afterIndex: number };

// ── Drag info ─────────────────────────────────────────────────────────────────

export type DragInfo = {
  id: string;
  fromIndex: number;
  toIndex: number;
};

/// ── Scope navigation ──────────────────────────────────────────────────────────
// The scope helpers live in the pure scopeFrames module (testable outside React Native).

export {
  SCOPE_ROLE, bodyOf, caseValuesText, frameResolves, getStepsAtScope, isBlockStep, setStepsAtScope, withBody,
} from "./scopeFrames";
export type { ScopeFrame, ScopeKind } from "./scopeFrames";

/** Every body a block step shows; a Loop's body is labelled like its row (for the breadcrumb). */
export function bodyFrames(step: ProgramStep, points?: Point[]): Omit<ScopeFrame, "stepId">[] {
  return blockBodyFrames(step, s => stepLabel(s, points));
}

// ── New steps (factories) ─────────────────────────────────────────────────────

/** The step types added by program editor v2; their defaults come from the catalog. */
const V2_TYPES = new Set<StepType>([
  "Note", "LoopControl", "Return", "EndProgram", "RaiseError", "Switch", "Try",
  "SavePosition", "SetSpeedFactor", "ListOp", "Prompt", "MoveC",
]);

/** Kinds whose catalog default is a plain value worth stamping onto a new step. */
const STAMPED_KINDS = new Set(["enum", "bool", "number", "integer", "text", "textList"]);

/**
 * Per-type starting values the catalog cannot express (fresh ids, empty bodies), and the
 * built-in fallback for an older controller without a catalog.
 */
function builtInDefaults(type: StepType): Partial<ProgramStep> {
  switch (type) {
    case "SetBlendRadius": return { blendRadius: 10 };
    case "SetOutput":      return { outputNumber: 1, outputValue: true };
    case "Wait":           return { waitMs: 500 };
    case "Loop":           return { loopCount: 1, loopSteps: [] };
    case "Label":          return { labelId: newId() };
    case "IfCondition":    return { condition: { combinator: "ALL", items: [] }, ifSteps: [] };
    case "CncProgram":     return { cncProgramSteps: [] };
    case "GripperAction":  return { auxAxisIndex: 0, gripperAction: "Open" };
    case "ConveyorAction": return { auxAxisIndex: 0, conveyorAction: "RunForward" };
    case "RotaryIndex":    return { auxAxisIndex: 0, rotaryDirection: 1, rotaryCount: 1 };
    case "SiloAction":     return { auxAxisIndex: 0, siloAction: "Present" };
    case "ConveyorTrack":  return { trackWait: true };
    case "ConveyorAddPart": return { partOffsetMm: 0 };
    case "Note":           return { comment: "", noteStyle: "note" };
    case "LoopControl":    return { loopControl: "break" };
    case "RaiseError":     return { errorMessage: "" };
    case "Switch":         return { switchExpr: "", switchCases: [{ id: newId(), values: ["1"], steps: [] }] };
    case "Try":            return { trySteps: [], catchSteps: [], tryRetries: 0 };
    case "SavePosition":   return { savePositionTo: "point" };
    case "SetSpeedFactor": return { speedFactor: 100 };
    case "ListOp":         return { listAction: "append" };
    case "Prompt":         return { promptMessage: "", promptButtons: ["OK"], promptInput: "none" };
    case "SerialCommand":  return { serialExpectReply: false, serialTimeoutMs: 1000 };
    default:               return {};
  }
}

/**
 * A new step of `type` with its starting values: the catalog's defaults for the v2 blocks (enum,
 * number and list fields), then the per-type values above. Only the fields a type uses are set —
 * an older build stamped forty unrelated fields onto every step.
 */
export function newStep(type: StepType): ProgramStep {
  const fromCatalog: Record<string, unknown> = {};
  if (V2_TYPES.has(type)) {
    for (const f of stepSpecFor(type)?.fields ?? []) {
      if (f.hidden || f.default == null || !STAMPED_KINDS.has(f.kind) || f.props) continue;
      fromCatalog[f.key] = Array.isArray(f.default) ? [...f.default] : f.default;
    }
  }
  return { id: newId(), type, ...(fromCatalog as Partial<ProgramStep>), ...builtInDefaults(type) };
}

// ── Catalog row summaries ─────────────────────────────────────────────────────

/** One field's value as row text ("" when unset). */
function summaryValue(step: ProgramStep, f: FieldSpec, points?: Point[]): string {
  const raw = step as unknown as Record<string, unknown>;
  const expr = f.exprKey ? step.expressions?.[f.exprKey] : undefined;
  if (expr) return expr;
  switch (f.kind) {
    case "target":
      if (f.key === "via") return step.viaPointNameExpr || step.viaPointName || "";
      return step.gridPoint ? "grid point" : step.stackPoint ? "stack point"
        : step.pointNameExpr || (step.pointId || step.pointName ? movePointName(step, points, "") : "");
    case "pointRef": return step.pointId || step.pointName ? movePointName(step, points, "") : "";
    case "varWrite": case "varRead": case "listVar": {
      const v = raw[f.key];
      return typeof v === "string" && v ? `$${v}` : "";
    }
    case "condition": {
      const g = raw[f.key] as ConditionGroup | undefined;
      return g?.items?.length ? conditionGroupText(g) : "";
    }
    case "textList": {
      const v = raw[f.key];
      return Array.isArray(v) ? v.filter(Boolean).join(", ") : "";
    }
    case "bool": {
      const v = raw[f.key];
      return v === true ? "on" : v === false ? "off" : "";
    }
    case "enum": {
      const v = raw[f.key];
      if (v == null || v === "") return "";
      return f.options?.find(o => String(o.value) === String(v))?.label.toLowerCase() ?? String(v);
    }
    default: {
      // Reference fields name the thing through their second prop (localId → localName).
      const name = f.props && f.props.length > 1 ? raw[f.props[1]] : undefined;
      const v = name ?? raw[f.key];
      if (v == null || v === "") return "";
      if (typeof v === "number") return f.unit ? `${v} ${f.unit}` : String(v);
      return typeof v === "string" ? v : "";
    }
  }
}

/**
 * A step's row summary from its catalog template (`→ {target} · {speed}`): each `{key}` becomes
 * the field's value, and a ` · ` part whose fields are all unset — or, for a decorated part like
 * `retry {tryRetries}`, still at their default — is dropped. Null without a catalog entry.
 */
export function catalogSummary(step: ProgramStep, points?: Point[]): string | null {
  const spec = stepSpecFor(step.type);
  if (!spec?.summary) return null;
  const byKey = new Map(spec.fields.map(f => [f.key, f]));
  const raw = step as unknown as Record<string, unknown>;
  const parts = spec.summary.split(" · ").map(part => {
    const keys = [...part.matchAll(/\{(\w+)\}/g)].map(m => m[1]);
    const decorated = part.replace(/\{\w+\}/g, "").trim().length > 0;
    let any = false;
    const text = part.replace(/\{(\w+)\}/g, (_m, key: string) => {
      const f = byKey.get(key);
      if (!f) return "";
      const v = summaryValue(step, f, points);
      const atDefault = f.default != null && JSON.stringify(raw[key]) === JSON.stringify(f.default);
      if (v && !(decorated && atDefault)) any = true;
      return v;
    });
    return keys.length === 0 || any ? text.trim() : "";
  });
  // A template that writes `${key}` around a variable field already has its `$`.
  const out = parts.filter(Boolean).join("  ·  ").replace(/\$\$/g, "$");
  return out || null;
}
