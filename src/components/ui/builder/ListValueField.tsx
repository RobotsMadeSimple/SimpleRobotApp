import React, { type ReactNode, useState } from "react";
import { Text } from "react-native";
import { SegmentedControl } from "@/src/components/ui/kit";
import type { ListElementType, ProgramStep, ProgramVariable } from "@/src/models/robotModels";
import { ms } from "./builderStyles";
import { ExpressionField } from "./expressions/ExpressionEditorModal";

type Mode = "here" | "expr" | "fields";

/** What a Points or Objects list gets: where the robot is, a whole value from elsewhere, or fields typed one by one. */
export function ListValueField({ step, set, elementType, fields, variables, contextVariables }: {
  step: ProgramStep;
  set: (p: Partial<ProgramStep>) => void;
  elementType: ListElementType;
  /** The editor for the separate fields. */
  fields: ReactNode;
  variables?: ProgramVariable[];
  contextVariables?: ProgramVariable[];
}) {
  const points = elementType === "Point";
  const here = points ? "here" : "hereJoints";
  const expr = step.listValueExpr?.trim() ?? "";
  const hasFields = Object.keys(step.listFields ?? {}).length > 0;
  const [mode, setMode] = useState<Mode>(
    hasFields ? "fields"
      : expr.toLowerCase() === here.toLowerCase() ? "here"
      : expr ? "expr"
      // Append with nothing set adds the robot's position to a Points list.
      : points && step.listAction === "append" ? "here" : "fields");

  function pick(m: Mode) {
    setMode(m);
    set({ listValueExpr: m === "here" ? here : undefined, ...(m === "fields" ? {} : { listFields: undefined }) });
  }

  return (
    <>
      <Text style={[ms.fieldLabel, { marginTop: 12 }]}>VALUE</Text>
      <SegmentedControl<Mode>
        size="sm"
        style={{ marginTop: 6 }}
        options={[
          { label: points ? "Robot's position" : "Joint values", value: "here" },
          { label: "Variable", value: "expr" },
          { label: points ? "Coordinates" : "Fields", value: "fields" },
        ]}
        value={mode}
        onChange={pick}
      />
      {mode === "here" ? (
        <Text style={ms.hintText}>{points ? "Where the robot is when this step runs." : "The robot's joint values when this step runs, as j1…j4."}</Text>
      ) : mode === "expr" ? (
        <ExpressionField style={ms.input} value={expr} onChange={v => set({ listValueExpr: v || undefined })}
          title="Value" preview={false}
          hint={points ? "A whole point: a point variable, one element of a points list, lastTarget or poseOf(…)." : "A whole element: $list[i], jointsOf(…) or poseOf(…)."}
          placeholder={points ? "$point  or  $points[$i]" : "$list[$i]"} variables={variables} contextVariables={contextVariables} />
      ) : fields}
    </>
  );
}
