import React, { useState } from "react";
import { ScrollView, Text, TouchableOpacity } from "react-native";
import { SegmentedControl } from "@/src/components/ui/kit";
import { isPointVariable, type Point, type ProgramVariable } from "@/src/models/robotModels";
import { ms } from "./builderStyles";
import { PointRefField } from "./catalogFieldControls";
import { ExpressionField } from "./expressions/ExpressionEditorModal";

export type PointValue = { expr: string | undefined; pointId?: string };

type Mode = "here" | "point" | "expr";

/**
 * What a point variable is set to (the controller's TryPointValue): the robot's position when the
 * step runs, a saved point, or another variable ($p, $pts[$i]) or poseOf(…).
 */
export function PointValueField({ label, value, onChange, points, variables, contextVariables, exclude, placeholder }: {
  label: string;
  value: PointValue;
  onChange: (v: PointValue) => void;
  points: Point[];
  variables?: ProgramVariable[];
  contextVariables?: ProgramVariable[];
  /** The variable being set, left out of the suggestions. */
  exclude?: string;
  /** Shown while nothing is chosen, e.g. a routine's default. */
  placeholder?: string;
}) {
  const expr = value.expr?.trim() ?? "";
  const [mode, setMode] = useState<Mode>(
    !value.pointId && expr.toLowerCase() === "here" ? "here"
      : !value.pointId && /[$(]/.test(expr) ? "expr" : "point");
  const others = [...(variables ?? []), ...(contextVariables ?? [])].filter(v => isPointVariable(v) && v.name !== exclude);

  function pickMode(m: Mode) {
    setMode(m);
    onChange({ expr: m === "here" ? "here" : undefined });
  }

  return (
    <>
      <SegmentedControl<Mode>
        size="sm"
        style={{ marginTop: 6 }}
        options={[{ label: "Saved point", value: "point" }, { label: "Robot's position", value: "here" }, { label: "Variable", value: "expr" }]}
        value={mode}
        onChange={pickMode}
      />
      {mode === "here" ? (
        <Text style={ms.hintText}>Where the robot is when this step runs.</Text>
      ) : mode === "point" ? (
        <PointRefField label={label} pointId={value.pointId} pointName={expr || undefined} points={points} noneLabel={placeholder}
          onChange={p => onChange(p ? { expr: p.name, pointId: p.id } : { expr: undefined })} />
      ) : (
        <>
          {others.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
              style={{ marginTop: 8 }} contentContainerStyle={{ gap: 6 }}>
              {others.map(v => {
                const active = expr === `$${v.name}`;
                return (
                  <TouchableOpacity key={v.id} style={[ms.seg, { flexGrow: 0, flexShrink: 0, flexBasis: "auto", paddingHorizontal: 12, paddingVertical: 7 }, active && ms.segActive]}
                    onPress={() => onChange({ expr: `$${v.name}` })} activeOpacity={0.8}
                    accessibilityRole="button" accessibilityState={{ selected: active }}>
                    <Text style={[ms.segText, { fontSize: 13 }, active && ms.segTextActive]}>${v.name}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
          <ExpressionField style={ms.input} value={expr} onChange={v => onChange({ expr: v || undefined })}
            title={label} preview={false} hint="A whole point: a point variable, one element of a points list, or poseOf(…)."
            placeholder="$otherPoint  or  $points[$i]" variables={variables} contextVariables={contextVariables} />
        </>
      )}
    </>
  );
}
