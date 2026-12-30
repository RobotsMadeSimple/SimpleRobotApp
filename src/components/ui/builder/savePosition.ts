import type { FieldSpec, ProgramStep } from "@/src/models/robotModels";

// Save Position saves to a point. A variable is set with Set Variable or List and the robot's position
// ("here"). Programs made before that may have a Save Position step with a variable: those still run and
// keep their old fields.

export function savesToVariable(step: ProgramStep): boolean {
  return step.savePositionTo !== "point" && !!step.variableName;
}

/** The old form's fields. */
export const SAVE_TO_VARIABLE_FIELDS = ["savePositionTo", "variableName", "savePositionMode", "savePositionIndex"];

/** A saved point holds a position, so joint values are not offered for it. */
export function savePositionField(f: FieldSpec): FieldSpec {
  return f.key === "savePositionSource" ? { ...f, options: f.options?.filter(o => o.value !== "joints"), help: "" } : f;
}

export function savePositionSummary(step: ProgramStep, pointName: string): string {
  const from = step.savePositionSource === "joints" ? "Joint values  ·  " : step.savePositionSource === "target" ? "Last target  ·  " : "";
  if (!savesToVariable(step)) return `${from}→ ${pointName}`;
  const mode = step.savePositionMode ?? "replace";
  return `${from}→ $${step.variableName}${mode === "replace" ? "" : `  ·  ${mode}`}`;
}
