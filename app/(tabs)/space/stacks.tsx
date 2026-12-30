import { usePaneLayout, useWideContent } from "@/src/components/ui/responsive";
import { NotConnectedOverlay } from "@/src/components/ui/NotConnectedOverlay";
import { DeleteIconButton } from "@/src/components/ui/DeleteIconButton";
import { accents, Button, colors, EmptyState, InfoTip, ListRow, PageHeader, SectionHeader, spacing } from "@/src/components/ui/kit";
import { RobotStack } from "@/src/models/robotModels";
import { useStacks } from "@/src/providers/RobotProvider";
import { robotClient } from "@/src/services/RobotConnectService";
import { usePushOnce } from "@/src/hooks/usePushOnce";
import { Layers, Plus } from "lucide-react-native";
import { FlatList, StyleSheet, View } from "react-native";
import { appAlert } from "@/src/components/ui/AppAlert";

export default function StacksPage() {
  const pushOnce = usePushOnce();
  const stacks = useStacks();
  const wideContent = useWideContent();
  // Desktop-tier only: two columns of stack cards, one on tablets/phones.
  const twoCol = usePaneLayout() === "desktop";

  const openStack = (id: string) => pushOnce(`/space/stack-edit?id=${encodeURIComponent(id)}`);

  function handleDelete(item: RobotStack) {
    appAlert(
      "Delete Stack",
      `Delete "${item.name}"? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => robotClient.deleteStack(item.id).catch(() => {}),
        },
      ]
    );
  }

  const renderItem = ({ item }: { item: RobotStack }) => (
    <ListRow
      title={item.name}
      subtitle={
        `Base: ${item.basePointName || "—"}\n` +
        `Offset (${item.offsetX}, ${item.offsetY}, ${item.offsetZ})` +
        (item.maxCount != null ? `  ·  max ${item.maxCount}` : "")
      }
      subtitleLines={2}
      icon={<Layers size={20} color={accents.purple} />}
      iconColor={accents.purpleSoft}
      onPress={() => openStack(item.id)}
      chevron
      right={<DeleteIconButton size={15} style={gs.deleteBtn} onPress={() => handleDelete(item)} />}
      style={[twoCol && gs.stackCard]}
    />
  );

  return (
    <View style={gs.page}>
      <NotConnectedOverlay />
      <PageHeader title="Stacks" subtitle="1D position arrays with optional round-robin indexing" />

      <FlatList
        key={twoCol ? "2col" : "1col"}
        data={stacks}
        keyExtractor={item => item.id}
        renderItem={renderItem}
        numColumns={twoCol ? 2 : 1}
        columnWrapperStyle={twoCol ? gs.columnWrapper : undefined}
        contentContainerStyle={[gs.listContent, wideContent]}
        ListHeaderComponent={
          <SectionHeader
            title="Stacks"
            style={gs.hint}
            right={<InfoTip text="A stack steps from a base point along one offset: each index multiplies the step offset. Set a max count to make the index wrap around (round-robin) instead of growing without bound." />}
          />
        }
        ListEmptyComponent={
          <EmptyState
            icon={<Layers size={40} color={colors.textFaint} />}
            title="No Stacks"
            subtitle="Add one, then teach it from the robot's position or enter the step by hand."
          />
        }
        ListFooterComponent={
          <Button
            variant="dashed"
            label="New Stack"
            icon={<Plus size={16} color={accents.purple} />}
            style={gs.addCard}
            textStyle={gs.addCardText}
            onPress={() => pushOnce("/space/stack-edit")}
          />
        }
      />
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const gs = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },

  listContent: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.sm + 2 },
  hint: { marginBottom: spacing.sm },

  columnWrapper: { gap: spacing.sm + 2 },
  stackCard: { flex: 1 },

  deleteBtn: { padding: spacing.xs },

  addCard: { marginTop: 2, borderColor: accents.purple },
  addCardText: { color: accents.purple },
});
