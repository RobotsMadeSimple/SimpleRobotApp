import {
  Button,
  colors,
  PageHeader,
  spacing,
} from "@/src/components/ui/kit";
import {
  EditorCard,
  FieldGroup,
  FieldHint,
  FieldLabel,
  SectionHeading,
} from "@/src/components/space/EditorCard";
import {
  EMPTY_OFFSET_DRAFT,
  LocalInput,
  OffsetDraft,
  OffsetGrid,
  offsetToDraft,
  parseOffsetDraft,
} from "@/src/components/space/OffsetFields";
import { SpaceEditLayout, SpacePreview3D } from "@/src/components/space/space3d";
import type { Cell3DPreview } from "@/src/components/ui/cell3d/bridge";
import { useLocals } from "@/src/providers/RobotProvider";
import { robotClient } from "@/src/services/RobotConnectService";
import { router, useLocalSearchParams } from "expo-router";
import { Crosshair } from "lucide-react-native";
import { useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from "react-native";

/**
 * Local editor — name, description and offset of one local coordinate frame. Route param `id`
 * edits that local (found by its stable id, so a rename keeps it the same local); no id creates one.
 */
export default function LocalEditPage() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const locals = useLocals();

  const isNew    = !id || id === "new";
  const existing = isNew ? null : (locals.find(l => l.id === id) ?? null);

  const [draft, setDraft] = useState<OffsetDraft>(() => existing ? offsetToDraft(existing) : EMPTY_OFFSET_DRAFT);

  // Sync the draft if the local loads after navigation or changes on the controller.
  const existingKey = existing ? JSON.stringify(existing) : "";
  const [seedKey, setSeedKey] = useState(existingKey);
  if (existingKey !== seedKey) {
    setSeedKey(existingKey);
    if (existing) setDraft(offsetToDraft(existing));
  }

  const set = (fields: Partial<OffsetDraft>) => setDraft(d => ({ ...d, ...fields }));

  const name = draft.name.trim();
  const nameClash = !!name && locals.some(l => l.name === name && l.id !== existing?.id);
  const canSave = !!name && !nameClash && (isNew || !!existing);

  function handleSave() {
    if (!canSave) return;
    const p = parseOffsetDraft(draft);
    if (existing) {
      robotClient.editLocal(existing.name, {
        newName:     p.name !== existing.name ? p.name : undefined,
        description: p.description,
        x: p.x, y: p.y, z: p.z,
        rx: p.rx, ry: p.ry, rz: p.rz,
      });
    } else {
      robotClient.createLocal(p);
    }
    if (router.canGoBack()) router.back(); else router.replace("/space/locals");
  }

  const title = isNew ? "New Local" : "Edit Local";

  const pose = parseOffsetDraft(draft);
  const preview = useMemo<Cell3DPreview>(() => ({
    kind: "local",
    id: existing?.id || undefined,
    name: pose.name || "New local",
    pose: { x: pose.x, y: pose.y, z: pose.z, rx: pose.rx, ry: pose.ry, rz: pose.rz },
  }), [existing?.id, pose.name, pose.x, pose.y, pose.z, pose.rx, pose.ry, pose.rz]);

  const identity = (
    <FieldGroup>
      <View>
        <FieldLabel text="Name" />
        <LocalInput
          value={draft.name}
          onChange={v => set({ name: v })}
          placeholder="e.g. Workbench A"
          autoCapitalize="words"
          returnKeyType="next"
        />
        {nameClash && <Text style={s.error}>Another local already has this name.</Text>}
      </View>
      <View>
        <FieldLabel text="Description" />
        <LocalInput
          value={draft.description}
          onChange={v => set({ description: v })}
          placeholder="Optional"
          returnKeyType="next"
        />
      </View>
    </FieldGroup>
  );

  // The offset, with the calibration wizard that works it out from a few touched points.
  const offset = (
    <FieldGroup>
      <SectionHeading
        title="Offset"
        unit="mm / °"
        tip="Where this frame's origin sits in world coordinates, and how it is rotated. Points measured while the local is active are relative to it."
      />
      <OffsetGrid draft={draft} axes={["x", "y", "z", "rx", "ry", "rz"]} onChange={(a, v) => set({ [a]: v })} />
      <FieldHint>The wizard works these out from a few points you touch with the robot, or enter them by hand.</FieldHint>
      <Button
        variant="secondary"
        label={isNew ? "Calibrate with the wizard" : "Recalibrate with the wizard"}
        icon={<Crosshair size={16} color={colors.textSecondary} />}
        onPress={() => (existing ? router.push(`/space/local-teach?id=${encodeURIComponent(existing.id!)}`)
          : router.replace(name ? `/space/local-teach?name=${encodeURIComponent(name)}` : "/space/local-teach"))}
      />
    </FieldGroup>
  );

  return (
    <KeyboardAvoidingView
      style={s.page}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <PageHeader
        title={title}
        subtitle="A coordinate frame that point coordinates are measured from"
        crumbs={[
          { label: "Space", href: "/space" },
          { label: "Locals", href: "/space/locals" },
          { label: title },
        ]}
        backTo="/space/locals"
        right={<Button label="Save" size="sm" onPress={handleSave} disabled={!canSave} />}
      />

      {/* Wide: fields scroll in a left column, the 3D viewer stays fixed on the right. Narrow: fields,
          then the viewer below. */}
      <SpaceEditLayout
        form={<EditorCard left={[identity]} right={[offset]} vertical />}
        viewer={fill => <SpacePreview3D preview={preview} collapsible={false} fill={fill} />}
      />
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  row:         { flexDirection: "row", gap: spacing.lg, alignItems: "flex-start" },
  fieldsCol:   { width: 420 },
  viewerCol:   { flex: 1, minWidth: 0 },
  error: { fontSize: 12, color: colors.danger, marginTop: spacing.xs },
});
