import { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { SegmentedControl, accents } from "@/src/components/ui/kit";
import { type IoDeviceState, isPointVariable, type ProgramStep, type ProgramVariable, variableList } from "@/src/models/robotModels";
import { ms } from "./builderStyles";
import { ExpressionField } from "./expressions/ExpressionEditorModal";
import { ExpressionInput } from "./NumericInputs";
import { VarPickerModal, VarSelectorButton } from "./VarPicker";

type Source = "value" | "cell";

/** Start Recording: a value added to a list at an interval, or a load cell. Stop Recording: which one. */
export function RecordingFields({ step, set, setExpr, variables, contextVariables, ioDevices, onSaveVariable }: {
  step: ProgramStep;
  set: (p: Partial<ProgramStep>) => void;
  setExpr: (key: string, expr: string | undefined) => void;
  variables?: ProgramVariable[];
  contextVariables?: ProgramVariable[];
  ioDevices: IoDeviceState[];
  onSaveVariable?: (v: ProgramVariable) => void;
}) {
  const start = step.type === "StartRecording";
  const [picker, setPicker] = useState(false);
  const [source, setSource] = useState<Source>(step.loadCellPin != null && !step.recordValueExpr ? "cell" : "value");
  // A load cell is a value like any other ($io.<device>.<load cell>): only a step that already captures one offers it.
  const [offerCell] = useState(source === "cell");
  const cell = start ? source === "cell" : step.loadCellPin != null;

  const deviceId = step.loadCellDeviceId ?? ioDevices.find(d => (d.pins ?? []).some(p => p.type === "LoadCell"))?.id;
  const cells = ioDevices.flatMap(d => (d.pins ?? []).filter(p => p.type === "LoadCell").map(p => ({ device: d, pin: p })));

  const lists = (variables ?? []).filter(v => !!variableList(v) && !isPointVariable(v)
    && (!start || !cell || variableList(v)?.elementType === "Record"));
  const list = (variables ?? []).find(v => v.name === step.recordVariableName);
  const type = list ? variableList(list)?.elementType : undefined;

  function pickSource(s: Source) {
    setSource(s);
    set(s === "value" ? { loadCellDeviceId: undefined, loadCellPin: undefined } : { recordValueExpr: undefined, recordIntervalMs: undefined });
    if (s === "cell") setExpr("recordIntervalMs", undefined);
  }

  return (
    <>
      {start && offerCell && (
        <>
          <Text style={ms.fieldLabel}>RECORD</Text>
          <SegmentedControl<Source> size="sm" style={{ marginTop: 6 }} value={source} onChange={pickSource}
            options={[{ label: "A value", value: "value" }, { label: "A load cell", value: "cell" }]} />
        </>
      )}

      {start && !cell && (
        <>
          <Text style={[ms.fieldLabel, { marginTop: 12 }]}>VALUE</Text>
          <ExpressionField style={ms.input} value={step.recordValueExpr ?? ""} onChange={v => set({ recordValueExpr: v || undefined })}
            title="Value" preview={false} placeholder={type === "Point" ? "here" : "$variable"}
            hint={type === "Point" ? "A whole position: here, a point variable or poseOf(…)." : "Read again for every sample. A sensor or load cell is under IO."}
            variables={variables} contextVariables={contextVariables} />
          <Text style={[ms.fieldLabel, { marginTop: 12 }]}>EVERY  (ms)</Text>
          <ExpressionInput style={ms.input} fieldKey="recordIntervalMs" value={step.recordIntervalMs} expressions={step.expressions}
            onChangeValue={v => set({ recordIntervalMs: v !== undefined ? Math.max(1, Math.round(v)) : undefined })}
            onChangeExpr={setExpr} variables={variables} placeholder="100" />
        </>
      )}

      {cell && (
        <>
          <Text style={[ms.fieldLabel, { marginTop: 12 }]}>LOAD CELL</Text>
          {cells.length === 0 ? (
            <Text style={ms.hintText}>No load cells are set up. Add one on the I/O page.</Text>
          ) : (
            <View style={[ms.segRow, { flexWrap: "wrap" }]}>
              {cells.map(({ device, pin }) => {
                const active = deviceId === device.id && step.loadCellPin === pin.pin;
                return (
                  <TouchableOpacity key={`${device.id}:${pin.pin}`} style={[ms.seg, active && ms.segActive, { flex: 1 }]} activeOpacity={0.8}
                    onPress={() => set({ loadCellDeviceId: device.id, loadCellPin: pin.pin })}>
                    <Text style={[ms.segText, active && ms.segTextActive]} numberOfLines={1}>
                      {`${pin.name || `Pin ${pin.pin}`}${ioDevices.length > 1 ? `  ·  ${device.name || device.id}` : ""}`}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </>
      )}

      {(start || !cell) && (
        <>
          <VarSelectorButton label={start ? "INTO LIST" : "RECORDING INTO"} value={step.recordVariableName} accent={accents.cyan}
            placeholder={start ? "None — tap to select" : "Every recording"} onPress={() => setPicker(true)} />
          <VarPickerModal visible={picker} onClose={() => setPicker(false)} variables={lists} selected={step.recordVariableName}
            showNone={!start} title={start ? "Into List" : "Recording Into"}
            onSelect={v => { set({ recordVariableName: v?.name }); setPicker(false); }}
            {...(start ? { create: { type: "list" as const, elementType: "Record" as const }, onCreateVariable: onSaveVariable } : {})}
            allVariables={variables} />
        </>
      )}

      <Text style={[ms.hintText, { marginTop: 8 }]}>
        {!start
          ? cell ? "Stops this load cell's recording and puts its samples in the list." : "Also stops by itself when the program ends."
          : cell ? "The list is filled when the recording stops, with t (time), v (weight) and r (raw reading)."
          : type === "Record" ? "Each sample is added as t (milliseconds since the start) and v (the value)."
          : "Each sample is added at the end of the list."}
      </Text>
    </>
  );
}
