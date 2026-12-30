import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Check, Upload } from "lucide-react-native";
import { appAlert } from "@/src/components/ui/AppAlert";
import { GcodeAxisField } from "@/src/components/ui/gcode/GcodeAxisSheet";
import { GcodeCheckResult } from "@/src/components/ui/gcode/GcodeCheckResult";
import { GcodeZeroField } from "@/src/components/ui/gcode/GcodeZeroPicker";
import { useGcodeCheck } from "@/src/components/ui/gcode/useGcodeCheck";
import { Button, buttonTextColor, colors, SegmentedControl } from "@/src/components/ui/kit";
import { ProgramStep } from "@/src/models/robotModels";
import { storedGcodeName } from "@/src/services/gcodeProgram";
import { robotClient } from "@/src/services/RobotConnectService";
import { pickSrsFile } from "@/src/services/srsFile";
import { ms } from "./builderStyles";

/** Fields of a G-code step in a block program: a file on the robot (or one added here), or a few
 *  lines typed in; where its zero is, and what its A drives; and the controller's check of it all. */
export function GcodeProgramFields({ draft, set }: {
  draft: ProgramStep;
  set: (fields: Partial<ProgramStep>) => void;
}) {
  const [mode, setMode] = useState<"file" | "inline">(draft.gcodeFile == null && draft.gcodeText != null ? "inline" : "file");
  const [files, setFiles] = useState<string[] | null>(null);
  const [adding, setAdding] = useState(false);

  const refresh = useCallback(() => robotClient.listGcodeFiles().then(setFiles).catch(() => setFiles([])), []);
  useEffect(() => { void refresh(); }, [refresh]);

  const check = useGcodeCheck(
    mode === "file" ? (draft.gcodeFile ? { name: draft.gcodeFile } : null) : { text: draft.gcodeText ?? "" },
    draft,
  );

  async function addFile() {
    try {
      const picked = await pickSrsFile();
      if (!picked) return;
      const name = storedGcodeName(picked.fileName);
      const store = async () => {
        setAdding(true);
        try {
          await robotClient.uploadGcodeFile(name, picked.text);
          await refresh();
          set({ gcodeFile: name, gcodeText: undefined });
        } catch (e) {
          appAlert("Couldn't add the file", e instanceof Error ? e.message : String(e));
        } finally { setAdding(false); }
      };
      if (files?.some(f => f.toLowerCase() === name.toLowerCase())) {
        appAlert("Replace the file?", `The robot already has "${name}". Every program that runs it will use the new one.`, [
          { text: "Cancel", style: "cancel" }, { text: "Replace", style: "destructive", onPress: () => { void store(); } },
        ]);
      } else await store();
    } catch (e) {
      appAlert("Couldn't open the file", e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      <Text style={ms.fieldLabel}>SOURCE</Text>
      <SegmentedControl
        style={{ marginTop: 6 }}
        options={[{ label: "File", value: "file" }, { label: "Typed here", value: "inline" }]}
        value={mode}
        onChange={m => {
          setMode(m);
          // Keep exactly one source set.
          if (m === "file") set({ gcodeText: undefined });
          else set({ gcodeFile: undefined, gcodeText: draft.gcodeText ?? "" });
        }}
      />

      {mode === "file" ? (
        <>
          <Text style={[ms.fieldLabel, { marginTop: 14 }]}>FILE</Text>
          {files === null && <ActivityIndicator size="small" color={colors.accent} style={{ marginTop: 10 }} />}
          {files?.map(f => {
            const selected = draft.gcodeFile === f;
            return (
              <TouchableOpacity
                key={f}
                style={[ms.seg, { flex: 0, marginTop: 8, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 12 }, selected && ms.segActive]}
                onPress={() => set({ gcodeFile: f, gcodeText: undefined })}
                activeOpacity={0.8}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
              >
                <Text style={[ms.segText, { fontSize: 14, flexShrink: 1 }, selected && ms.segTextActive]} numberOfLines={1}>{f}</Text>
                {selected && <Check size={16} color={colors.accent} />}
              </TouchableOpacity>
            );
          })}
          {draft.gcodeFile && files && !files.includes(draft.gcodeFile) && (
            <Text style={ms.fieldError}>{`"${draft.gcodeFile}" is not on this robot.`}</Text>
          )}
          <Button label="Add a file" variant="secondary" size="sm" loading={adding} style={{ marginTop: 10 }}
            icon={<Upload size={14} color={buttonTextColor("secondary")} />} onPress={addFile} />
        </>
      ) : (
        <>
          <Text style={[ms.fieldLabel, { marginTop: 14 }]}>G-CODE</Text>
          <TextInput
            style={[ms.input, { height: 160, textAlignVertical: "top", fontFamily: "monospace" }]}
            value={draft.gcodeText ?? ""}
            onChangeText={t => set({ gcodeText: t, gcodeFile: undefined })}
            placeholder={"G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F300\nG1 X10 Y0"}
            placeholderTextColor={colors.textFaint}
            multiline
            autoCapitalize="characters"
            autoCorrect={false}
          />
        </>
      )}

      <Text style={[ms.fieldLabel, { marginTop: 14 }]}>ZERO (WHERE X0 Y0 Z0 IS)</Text>
      <GcodeZeroField value={draft} onChange={set} />

      <Text style={[ms.fieldLabel, { marginTop: 14 }]}>A AXIS</Text>
      <GcodeAxisField value={draft} onChange={set} />

      <View style={{ marginTop: 12 }}><GcodeCheckResult state={check} /></View>
    </>
  );
}
