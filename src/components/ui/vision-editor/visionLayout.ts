import { useCallback, useState } from "react";
import { StyleSheet, type LayoutChangeEvent } from "react-native";
import { colors, spacing } from "@/src/components/ui/kit";
import { usePaneLayout } from "@/src/components/ui/responsive";

// One layout for every vision editor page (the program's main view, a tool, a layer): settings on the
// left, the camera feed in a pane on the right. It goes two-column only when the PAGE (not the window —
// the sidebar nav takes its share) has room for both: the feed pane's minimum plus a readable editor
// column. Narrower, everything stacks in one column with the feed on top.

const FEED_MIN_W = 420;
const EDITOR_MIN_W = 380;
export const VISION_TWO_PANE_MIN = FEED_MIN_W + EDITOR_MIN_W;

/** Whether the page has room for two columns. Before the first layout, guess from the window tier. */
export function useVisionTwoPane() {
  const tierWide = usePaneLayout() !== "single";
  const [width, setWidth] = useState<number | null>(null);
  const onLayout = useCallback((e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width), []);
  return { twoPane: width == null ? tierWide : width >= VISION_TWO_PANE_MIN, onLayout };
}

export const vpl = StyleSheet.create({
  row: { flex: 1, flexDirection: "row", width: "100%" },
  /** Left column: a steady reading width, centred when there's extra room. */
  editorContent: { padding: spacing.lg, gap: spacing.sm, width: "100%", maxWidth: 720, alignSelf: "center" },
  /** Right column: the feed. */
  feedPane: {
    width: "46%", minWidth: FEED_MIN_W, maxWidth: 820, flexGrow: 0, flexShrink: 0,
    borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border,
  },
  feedPaneContent: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: spacing.xl, gap: spacing.sm },
});
