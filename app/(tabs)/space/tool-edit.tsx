import {
  Button,
  Card,
  colors,
  Divider,
  PageHeader,
  radii,
  spacing,
} from "@/src/components/ui/kit";
import {
  FieldGroup,
  FieldHint,
  FieldLabel,
  SectionHeading,
  TeachButton,
} from "@/src/components/space/EditorCard";
import {
  EMPTY_OFFSET_DRAFT,
  LocalInput,
  OffsetAxis,
  OffsetDraft,
  OffsetGrid,
  offsetToDraft,
  parseOffsetDraft,
} from "@/src/components/space/OffsetFields";
import { SpaceEditLayout, SpacePreview3D } from "@/src/components/space/space3d";
import type { Cell3DPreview } from "@/src/components/ui/cell3d/bridge";
import { absToolModel } from "@/src/components/ui/cell3d/useCell3DFeed";
import { ASTRO_BUILTIN_ROBOT } from "@/src/components/ui/cell3d/astroRobot";
import type { RobotDef } from "@/src/components/ui/cell3d/cellTypes";
import { flangeMount, NEW_TORCH, torchShapes, torchTcp, type TorchModel } from "@/src/components/ui/cell3d/sceneModels";
import { useConnected, useSelectedRobot, useTools } from "@/src/providers/RobotProvider";
import { robotClient } from "@/src/services/RobotConnectService";
import { router, useLocalSearchParams } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useMemo, useRef, useState } from "react";
import { Box, ImagePlus, Plus, X } from "lucide-react-native";
import { Image, KeyboardAvoidingView, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { isAstroType } from "@/src/models/robotTypes";

/**
 * Tool editor — name, description and TCP offset of one tool. Route param `id` edits that tool
 * (found by its stable id, so a rename keeps it the same tool); no id creates a new one.
 */
export default function ToolEditPage() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const tools  = useTools();
  const robot  = useSelectedRobot();
  const isAstro = isAstroType(robot?.robotType);

  const isNew    = !id || id === "new";
  const existing = isNew ? null : (tools.find(t => t.id === id) ?? null);

  const [draft, setDraft] = useState<OffsetDraft>(() => existing ? offsetToDraft(existing) : EMPTY_OFFSET_DRAFT);

  // The tool's 3D model: from a tool package (meshes + moving parts), or a welding torch built here
  // from its sizes. Its mount offset — where the model sits on the flange — is editable here.
  const savedModel = existing?.model && typeof existing.model === "object" ? (existing.model as Record<string, any>) : null;
  const [modelObj, setModelObj] = useState<Record<string, any> | null>(savedModel);
  const torch = modelObj?.model?.type === "torch" ? (modelObj.model as TorchModel) : null;
  const meshCount  = Array.isArray(modelObj?.meshes) ? modelObj!.meshes.length : 0;
  const movingCount = Array.isArray(modelObj?.moving) ? modelObj!.moving.length : 0;
  const hasModel   = meshCount > 0 || !!modelObj?.shapes?.length;
  const mountDraftFrom = (m: Record<string, any> | null): OffsetDraft =>
    offsetToDraft({ name: "", description: "", ...(m?.transform ?? {}) } as any);
  const [mountDraft, setMountDraft] = useState<OffsetDraft>(() => mountDraftFrom(savedModel));

  // Sync the draft if the tool loads after navigation, and again when the saved tool itself
  // changes — e.g. after re-teaching its offset in the wizard. The thumbnail is excluded here so
  // capturing/saving a thumbnail (a side artifact) never resets the user's unsaved field edits.
  const existingKey = existing ? JSON.stringify({ ...existing, thumbnail: null }) : "";
  const [seedKey, setSeedKey] = useState(existingKey);
  if (existingKey !== seedKey) {
    setSeedKey(existingKey);
    if (existing) { setDraft(offsetToDraft(existing)); setModelObj(savedModel); setMountDraft(mountDraftFrom(savedModel)); }
  }

  // The tool's thumbnail (a data URL): shown here and on the Tools list. Kept in local state so a
  // capture/upload updates it live; synced from the saved tool when it changes outside this page.
  const savedThumb = existing?.thumbnail || null;
  const [thumb, setThumb] = useState<string | null>(savedThumb);
  const savedThumbRef = useRef<string | null>(savedThumb);
  if (savedThumb !== savedThumbRef.current) { savedThumbRef.current = savedThumb; setThumb(savedThumb); }

  // A capture token bumped to ask the 3D preview for a PNG; the reply lands in onViewCapture below.
  const [captureTok, setCaptureTok] = useState("");

  function persistThumb(dataUrl: string | null) {
    setThumb(dataUrl);
    savedThumbRef.current = dataUrl;
    if (existing) robotClient.editTool(existing.name, { thumbnail: dataUrl ?? "" });
  }
  function captureFromView() { setCaptureTok(`cap-${Date.now()}`); }
  async function uploadImage() {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], base64: true, quality: 0.8 });
      if (res.canceled) return;
      const a = res.assets?.[0]; if (!a) return;
      const dataUrl = a.base64 ? `data:${a.mimeType ?? "image/jpeg"};base64,${a.base64}` : a.uri;
      if (dataUrl) persistThumb(dataUrl);
    } catch { /* picker dismissed / unavailable */ }
  }

  // Auto-capture a close-up of the tool model alone, for a modelled tool that has no thumbnail yet, so the Tools
  // list shows a real picture of the tool on the robot without the user doing anything. The first
  // frames can arrive before the tool mesh has loaded (an empty grab the viewer rejects), so it
  // retries a few times until a capture lands — once `thumb` is set this effect re-runs and stops.
  useEffect(() => {
    if (!existing || !hasModel || thumb) return;
    let n = 0, timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (n >= 4) return;
      n++;
      setCaptureTok(`auto-${Date.now()}`);
      timer = setTimeout(tick, 2500);
    };
    timer = setTimeout(tick, 3000);
    return () => clearTimeout(timer);
  }, [existing, hasModel, thumb]);

  const set = (fields: Partial<OffsetDraft>) => setDraft(d => ({ ...d, ...fields }));

  const name = draft.name.trim();
  const nameClash = !!name && tools.some(t => t.name === name && t.id !== existing?.id);
  const canSave = !!name && !nameClash && (isNew || !!existing);

  // The robot being drawn: a torch mounts on its flange.
  const [robotDef, setRobotDef] = useState<RobotDef>(ASTRO_BUILTIN_ROBOT);
  const online = useConnected();
  useEffect(() => {
    const base = online ? robotClient.httpBaseUrl() : null;
    if (!base) return;
    let live = true;
    fetch(`${base}/cells/active`).then(r => r.json()).then(c => { if (live && c?.robot?.links) setRobotDef(c.robot); }).catch(() => {});
    return () => { live = false; };
  }, [online]);

  /** Puts a torch on the tool, or changes it: the TCP goes to the end of its wire. */
  function setTorch(next: TorchModel) {
    const p = parseOffsetDraft(mountDraft);
    const mount = torch ? { x: p.x, y: p.y, z: p.z, rx: p.rx, ry: p.ry, rz: p.rz } : flangeMount(robotDef);
    setModelObj({ model: next, shapes: torchShapes(next), transform: mount });
    if (!torch) setMountDraft(mountDraftFrom({ transform: mount }));
    const tcp = torchTcp(next, mount, robotDef);
    setDraft(d => ({ ...d, x: String(tcp.x), y: String(tcp.y), z: String(tcp.z) }));
  }

  function handleSave() {
    if (!canSave) return;
    const p = parseOffsetDraft(draft);
    // When the tool has a 3D model, persist its (possibly edited) mount offset alongside.
    const mp = parseOffsetDraft(mountDraft);
    const model = hasModel
      ? { ...modelObj, transform: { x: mp.x, y: mp.y, z: mp.z, rx: mp.rx, ry: mp.ry, rz: mp.rz } }
      : savedModel ? {} : undefined; // an empty one takes the model off
    if (existing) {
      robotClient.editTool(existing.name, {
        newName:     p.name !== existing.name ? p.name : undefined,
        description: p.description,
        x: p.x, y: p.y, z: p.z,
        rx: p.rx, ry: p.ry, rz: p.rz,
        ...(model ? { model } : {}),
      });
    } else {
      robotClient.createTool(p);
      if (model) robotClient.editTool(p.name, { model });
    }
    if (router.canGoBack()) router.back(); else router.replace("/space/tools");
  }

  // Teach opens the TCP wizard. A saved tool is re-taught in place (by its stable id) and this
  // page reloads on return; a new one is created by the wizard, so it replaces this blank page.
  function openTeach() {
    if (existing?.id) {
      router.push(`/space/teach-tcp?id=${encodeURIComponent(existing.id)}`);
    } else {
      router.replace(name ? `/space/teach-tcp?name=${encodeURIComponent(name)}` : "/space/teach-tcp");
    }
  }

  const title = isNew ? "New Tool" : "Edit Tool";
  const axes: OffsetAxis[] = isAstro ? ["x", "y", "z", "rz"] : ["x", "y", "z", "rx", "ry", "rz"];

  const parsed = parseOffsetDraft(draft);
  // The preview draws THIS tool's model (with the mount offset being edited), not the robot's active
  // tool — so the view and the auto thumbnail show the tool being edited.
  const connected = useConnected();
  const mountKey = JSON.stringify(mountDraft);
  const previewModel = useMemo(() => {
    if (!modelObj || !connected || (meshCount > 0 && !existing?.id)) return undefined;
    const mp = parseOffsetDraft(mountDraft);
    const withMount = { ...modelObj, transform: { x: mp.x, y: mp.y, z: mp.z, rx: mp.rx, ry: mp.ry, rz: mp.rz } };
    return absToolModel(withMount, robotClient.httpBaseUrl(), existing?.id ?? "new");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelObj, existing?.id, mountKey, connected]);
  const preview = useMemo<Cell3DPreview>(() => ({
    kind: "tool", id: existing?.id || undefined, name: parsed.name || "New tool", x: parsed.x, y: parsed.y, z: parsed.z,
    ...(previewModel ? { model: previewModel } : {}),
  }), [existing?.id, parsed.name, parsed.x, parsed.y, parsed.z, previewModel]);

  const identity = (
    <FieldGroup>
      <View>
        <FieldLabel text="Name" />
        <LocalInput
          value={draft.name}
          onChange={v => set({ name: v })}
          placeholder="e.g. Gripper"
          autoCapitalize="words"
          returnKeyType="next"
        />
        {nameClash && <Text style={s.error}>Another tool already has this name.</Text>}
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

  // The TCP offset, with the teach wizard (ASTRO only) right beside it since teaching fills it in.
  const offset = (
    <FieldGroup>
      <SectionHeading
        title="TCP offset"
        unit="mm / °"
        tip="The tool center point's offset and rotation relative to the robot flange. This is the point that gets driven to saved coordinates while this tool is active."
        action={isAstro ? <TeachButton onPress={openTeach} /> : undefined}
      />
      <OffsetGrid draft={draft} axes={axes} onChange={(a, v) => set({ [a]: v })} />
      {isAstro && (
        <FieldHint>
          {isNew
            ? "Teach touches one point from several wrist angles and works out X/Y for you, or enter it by hand."
            : "Teach re-teaches X/Y by touching one point from several wrist angles. Z and rotation are kept."}
        </FieldHint>
      )}
    </FieldGroup>
  );

  // The tool's 3D model — a torch's sizes, and the mount offset that places any model on the flange.
  const model3d = (
    <FieldGroup>
      <SectionHeading
        title="3D model"
        unit={hasModel ? "mm / °" : undefined}
        tip="The 3D model that rides the flange while this tool is active — shown in the 3D view and on the Tools list. It comes from a tool package, or add a welding torch here. Adjust where it sits on the flange below."
      />
      {hasModel ? (
        <>
          {torch ? (
            <>
              <FieldHint>Welding torch. The TCP offset above is set to the end of its wire whenever you change it here.</FieldHint>
              <View style={s.torchRow}>
                <TorchField label="Angle (°)" value={torch.angle} min={0} max={90} onChange={angle => setTorch({ ...torch, angle })} />
                <TorchField label="Length (mm)" value={torch.length} min={20} max={400} onChange={length => setTorch({ ...torch, length })} />
              </View>
              <FieldHint>At 0° it points straight away from the flange, at 90° sideways. Where it sits on the flange:</FieldHint>
            </>
          ) : <FieldHint>
            {meshCount} mesh{meshCount === 1 ? "" : "es"}{movingCount ? ` · ${movingCount} moving part${movingCount === 1 ? "" : "s"}` : ""} — mount offset on the flange:
          </FieldHint>}
          <OffsetGrid draft={mountDraft} axes={["x", "y", "z", "rx", "ry", "rz"]} onChange={(a, v) => setMountDraft(d => ({ ...d, [a]: v }))} />
          {torch && <Button size="sm" variant="secondary" label="Remove model" onPress={() => setModelObj(null)} />}
        </>
      ) : (
        <>
          <FieldHint>{isAstro ? "No 3D model on this tool. Add a welding torch, or install a tool package." : "No 3D model on this tool. Install a tool package to give it one."}</FieldHint>
          {isAstro && <Button size="sm" variant="secondary" label="Add welding torch" icon={<Plus size={14} color={colors.textSecondary} />} onPress={() => setTorch(NEW_TORCH)} />}
        </>
      )}
    </FieldGroup>
  );

  // The tool's thumbnail — shown here and on the Tools list — laid out like a program's cover image
  // in the builder: the picture on the left, its actions stacked beside it, right under the name.
  const toolImage = !isNew && (
    <View style={s.imageRow}>
      <View style={s.imageWrap}>
        {thumb ? (
          <>
            <Image source={{ uri: thumb }} style={s.imagePreview} resizeMode="contain" />
            <TouchableOpacity style={s.imageRemove} onPress={() => persistThumb(null)} hitSlop={8} accessibilityLabel="Remove image">
              <X size={12} color={colors.textSecondary} />
            </TouchableOpacity>
          </>
        ) : (
          <View style={s.imagePlaceholder}>
            {hasModel ? <Text style={s.thumbEmpty}>Capturing…</Text> : <ImagePlus size={22} color={colors.borderStrong} />}
          </View>
        )}
      </View>
      <View style={s.imageActions}>
        <TouchableOpacity style={s.imageBtn} onPress={captureFromView} activeOpacity={0.75} accessibilityLabel="Capture from 3D model">
          <Box size={15} color={colors.accent} />
          <Text style={s.imageBtnText}>Capture from 3D model</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.imageBtn} onPress={uploadImage} activeOpacity={0.75} accessibilityLabel="Upload image">
          <ImagePlus size={15} color={colors.accent} />
          <Text style={s.imageBtnText}>Upload image</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <KeyboardAvoidingView
      style={s.page}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <PageHeader
        title={title}
        subtitle="A tool center point offset from the robot flange"
        crumbs={[
          { label: "Space", href: "/space" },
          { label: "Tools", href: "/space/tools" },
          { label: title },
        ]}
        backTo="/space/tools"
        right={<Button label="Save" size="sm" onPress={handleSave} disabled={!canSave} />}
      />

      {/* Wide: the tool fields scroll in a column on the left, the 3D viewer stays fixed on screen on
          the right. Narrow: fields, then the viewer under them. */}
      <SpaceEditLayout
        form={
          <Card>
            {identity}
            {toolImage ? <><Divider style={s.fieldDivider} />{toolImage}</> : null}
            <Divider style={s.fieldDivider} />
            {offset}
            {model3d ? <><Divider style={s.fieldDivider} />{model3d}</> : null}
          </Card>
        }
        viewer={fill => (
          <SpacePreview3D preview={preview} hint="Drawn at the robot's flange" collapsible={false} fill={fill} robotOnly
            captureToken={captureTok} captureSubject="tool" onViewCapture={(dataUrl) => persistThumb(dataUrl)} />
        )}
      />
    </KeyboardAvoidingView>
  );
}

/** A number of the torch, applied when the field is left. */
function TorchField({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    const v = parseFloat((text ?? "").replace(",", "."));
    if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)));
    setText(null);
  };
  return (
    <View style={{ flex: 1 }}>
      <FieldLabel text={label} />
      <LocalInput value={text ?? String(value)} onChange={setText} onBlur={commit} keyboardType="numeric" returnKeyType="done" />
    </View>
  );
}

const s = StyleSheet.create({
  torchRow: { flexDirection: "row", gap: spacing.md },
  page: { flex: 1, backgroundColor: colors.background },
  error: { fontSize: 12, color: colors.danger, marginTop: spacing.xs },

  // Desktop: a fixed-width fields column on the left, the wider 3D viewer on the right.
  row:         { flexDirection: "row", gap: spacing.lg, alignItems: "flex-start" },
  fieldsCol:   { width: 420 },
  viewerCol:   { flex: 1, minWidth: 0 },
  fieldDivider:{ marginVertical: spacing.lg - 2 },

  // Tool image: a square preview beside a column of actions.
  // Image row — the program builder's cover-image row (picture + stacked accent buttons).
  imageRow:    { flexDirection: "row", alignItems: "center", gap: 14 },
  imageWrap:   { width: 84, height: 84 },
  imagePreview: {
    width: 84, height: 84, borderRadius: radii.md, backgroundColor: "#ffffff",
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
  imagePlaceholder: {
    width: 84, height: 84, borderRadius: radii.md,
    backgroundColor: colors.background, borderWidth: 1.5, borderColor: colors.border, borderStyle: "dashed",
    justifyContent: "center", alignItems: "center",
  },
  imageRemove: {
    position: "absolute", top: -6, right: -6, width: 22, height: 22, borderRadius: 11,
    backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
    alignItems: "center", justifyContent: "center",
  },
  imageActions: { flex: 1, gap: spacing.sm, minWidth: 0 },
  imageBtn: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
    borderWidth: 1.5, borderColor: colors.accentBorder, borderRadius: radii.sm,
    paddingVertical: spacing.sm, paddingHorizontal: spacing.md, backgroundColor: colors.accentSoft,
  },
  imageBtnText: { fontSize: 13, fontWeight: "600", color: colors.accent, flexShrink: 1 },
  thumbEmpty: { fontSize: 11, color: colors.textFaint },
});
