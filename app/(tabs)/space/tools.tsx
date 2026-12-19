import { DeleteIconButton } from "@/src/components/ui/DeleteIconButton";
import {
  Button,
  Card,
  colors,
  Divider,
  EmptyState,
  InfoTip,
  PageHeader,
  radii,
  RadioRow,
  Screen,
  SectionHeader,
  spacing,
  type,
} from "@/src/components/ui/kit";
import { Tool } from "@/src/models/robotModels";
import { motionWarningSuffix } from "@/src/models/robotActivity";
import { useRobotStatus, useTools } from "@/src/providers/RobotProvider";
import { robotClient } from "@/src/services/RobotConnectService";
import { Plus, Wrench } from "lucide-react-native";
import { usePushOnce } from "@/src/hooks/usePushOnce";
import { Image, StyleSheet, Text, View } from "react-native";
import { appAlert } from "@/src/components/ui/AppAlert";
import { Space3DToggle, SpaceList3DLayout, useRememberedFlag } from "@/src/components/space/space3d";
import type { Cell3DOptions, Cell3DPreview } from "@/src/components/ui/cell3d/bridge";
import { useMemo } from "react";

// The optional 3D view: the active tool's TCP at the live flange. No saved points belong to a
// tool, so they start hidden (the Points chip shows them all).
const VIEW3D_OPTIONS: Cell3DOptions = { points: false, locals: false, sets: false, toggles: ["points", "locals", "sets"], fit: "robot" };

// ── Main page ─────────────────────────────────────────────────────────────────

export default function ToolsPage() {
  const pushOnce = usePushOnce();
  const tools      = useTools();
  const status     = useRobotStatus();
  const activeTool = status.activeTool;

  // Optional live 3D (hidden by default, remembered on this device): the selected (active) tool's
  // TCP drawn at the flange, by its stable id.
  const [show3d, setShow3d] = useRememberedFlag("space.tools.view3d", false);
  const activeToolId = (status as { activeToolId?: unknown }).activeToolId;
  const selected = tools.find(t => (typeof activeToolId === "string" && activeToolId ? t.id === activeToolId : t.name === activeTool)) ?? null;
  const toolPreview = useMemo<Cell3DPreview | null>(
    () => (selected ? { kind: "tool", id: selected.id, name: selected.name, x: selected.x, y: selected.y, z: selected.z } : null),
    [selected],
  );

  // Each tool is edited on its own page, linked by the tool's stable id.
  function openEdit(tool: Tool) {
    if (tool.id) pushOnce(`/space/tool-edit?id=${encodeURIComponent(tool.id)}`);
  }

  function confirmDelete(name: string) {
    appAlert(
      "Delete Tool",
      `Delete "${name}"? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => robotClient.deleteTool(name) },
      ]
    );
  }

  // Setting the active tool is confirmed first (and warns if the robot is live),
  // since the radio is now a deliberate action separate from opening the editor.
  function confirmSetTool(name: string, label: string) {
    const clearing = name === "None";
    appAlert(
      clearing ? "Clear active tool" : "Set active tool",
      (clearing ? "Use no tool (TCP at the flange origin)?" : `Make "${label}" the active tool?`) +
        motionWarningSuffix(status, "tool"),
      [
        { text: "Cancel", style: "cancel" },
        { text: clearing ? "Clear tool" : "Set tool", onPress: () => robotClient.setActiveTool(name) },
      ]
    );
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <View style={styles.container}>
      <PageHeader title="Tools" subtitle="Define TCP offsets and pick the active tool" right={<Space3DToggle on={show3d} onChange={setShow3d} />} />

      <SpaceList3DLayout show={show3d} persistKey="space-tools" options={VIEW3D_OPTIONS} preview={toolPreview}>
      <Screen>
        <SectionHeader
          title="Saved tools"
          icon={Wrench}
          right={<InfoTip text="A tool's offset defines its TCP (tool center point) relative to the robot flange. Activate a tool so saved points and moves target that offset instead of the raw flange position." />}
        />

        {/* No-tool row — always at top */}
        <Card padded={false}>
          <RadioRow
            title="No Tool"
            subtitleNode={<Text style={styles.toolCoords}>Origin (0, 0, 0)</Text>}
            selected={activeTool === ""}
            onPress={() => confirmSetTool("None", "No Tool")}
            style={styles.radioRowPad}
            right={
              activeTool === "" ? (
                <View style={styles.activeChip}>
                  <Text style={styles.activeChipText}>Active</Text>
                </View>
              ) : undefined
            }
          />
        </Card>

        {/* Empty state */}
        {tools.length === 0 && (
          <EmptyState
            icon={<Wrench size={28} color={colors.textFaint} />}
            title="No tools yet"
            subtitle="Tap below to define a TCP offset"
          />
        )}

        {/* Tool list */}
        {tools.length > 0 && (
          <Card padded={false}>
            {tools.map((tool, i) => {
              const isActive = activeTool === tool.name;
              const isLast   = i === tools.length - 1;
              return (
                <View key={tool.name}>
                  <RadioRow
                    title={tool.name}
                    subtitleNode={
                      <View style={styles.toolSub}>
                        {!!tool.description && (
                          <Text style={styles.toolDesc} numberOfLines={1}>{tool.description}</Text>
                        )}
                        <Text style={styles.toolCoords} numberOfLines={1}>
                          TCP {tool.x.toFixed(1)}, {tool.y.toFixed(1)}, {tool.z.toFixed(1)}
                        </Text>
                      </View>
                    }
                    selected={isActive}
                    onPress={() => openEdit(tool)}
                    onRadioPress={() => confirmSetTool(tool.name, tool.name)}
                    left={
                      <View style={styles.thumb}>
                        {tool.thumbnail
                          ? <Image source={{ uri: tool.thumbnail }} style={styles.thumbImg} resizeMode="contain" />
                          : <Wrench size={30} color={colors.textFaint} />}
                      </View>
                    }
                    style={[isActive && styles.toolRowActive, styles.radioRowPad]}
                    right={
                      <View style={styles.rowActions}>
                        {isActive && (
                          <View style={styles.activeChip}>
                            <Text style={styles.activeChipText}>Active</Text>
                          </View>
                        )}
                        {/* Delete */}
                        <DeleteIconButton style={styles.iconBtn} onPress={() => confirmDelete(tool.name)} />
                      </View>
                    }
                  />
                  {!isLast && <Divider />}
                </View>
              );
            })}
          </Card>
        )}

        {/* Add tool — outlined continuation card */}
        <Button
          variant="dashed"
          label="New Tool"
          icon={<Plus size={16} color={colors.accent} />}
          onPress={() => pushOnce("/space/tool-edit")}
        />

      </Screen>
      </SpaceList3DLayout>
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },

  // ── Tool row ──────────────────────────────────────────────────────────────
  // Tall rows like the I/O device cards: a large image plate with the name and details beside it.
  radioRowPad: {
    paddingHorizontal: spacing.md + 2,
    paddingVertical: spacing.md,
  },
  toolRowActive: {
    backgroundColor: colors.accentSoft,
  },
  rowActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm + 2,
  },

  // Leading tool thumbnail (auto close-up of the tool model / user image), or a wrench when there's none.
  thumb: {
    width: 76,
    height: 76,
    borderRadius: radii.md,
    backgroundColor: "#ffffff",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  thumbImg: { width: "100%", height: "100%" },

  toolSub: { gap: 2, marginTop: 2 },
  toolDesc: {
    fontSize: 12,
    color: colors.textFaint,
  },
  toolCoords: {
    ...type.mono,
    fontSize: 12,
    color: colors.textFaint,
  },

  activeChip: {
    backgroundColor: colors.accentSoft,
    borderRadius: radii.sm - 3,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  activeChipText: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.accent,
    letterSpacing: 0.3,
  },

  iconBtn: {
    padding: spacing.xs,
  },
});
