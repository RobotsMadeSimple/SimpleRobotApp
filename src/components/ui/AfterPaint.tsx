import { Children, ReactNode, startTransition, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { colors, radii, spacing } from "@/src/components/ui/kit";

// Keeps navigation instant: a page draws its header straight away and its heavy content right
// after. The content renders as a transition, so React works on it in slices and taps, scrolling
// and the back button keep working while it does.

/** False for the first frame of a page, then true. */
export function useAfterPaint(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => startTransition(() => setReady(true)));
    return () => cancelAnimationFrame(id);
  }, []);
  return ready;
}

/** Heavy page content, drawn just after the page itself is on screen. */
export function AfterPaint({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  return <>{useAfterPaint() ? children : fallback}</>;
}

const FIRST_BATCH = 8;
const BATCH = 12;

/**
 * A long list of cards, drawn a few at a time: the first screenful right after the page, the rest
 * in the background. Rows already drawn are left alone as more arrive.
 */
export function ProgressiveList({ children, placeholder }: {
  children: ReactNode;
  /** Shown for the first frame; default grey cards. */
  placeholder?: ReactNode;
}) {
  const items = Children.toArray(children);
  const total = items.length;
  const [shown, setShown] = useState(0);

  useEffect(() => {
    if (shown >= total) return;
    const id = requestAnimationFrame(() =>
      startTransition(() => setShown(n => (n === 0 ? FIRST_BATCH : n + BATCH))));
    return () => cancelAnimationFrame(id);
  }, [shown, total]);

  return (
    <>
      {items.slice(0, shown)}
      {shown === 0 && total > 0 &&
        (placeholder !== undefined ? placeholder : <CardSkeletons count={Math.min(total, 5)} />)}
    </>
  );
}

/** Grey placeholder cards for a list that is loading or about to be drawn. */
export function CardSkeletons({ count = 5 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={s.card} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={s.tile} />
          <View style={s.lines}>
            <View style={[s.line, { width: "42%" }]} />
            <View style={[s.line, s.lineThin, { width: "64%" }]} />
          </View>
        </View>
      ))}
    </>
  );
}

const s = StyleSheet.create({
  card: {
    flexDirection: "row", alignItems: "center", gap: spacing.md,
    padding: spacing.md + 2, borderRadius: radii.lg, backgroundColor: colors.surface,
  },
  tile:     { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.background },
  lines:    { flex: 1, gap: spacing.sm },
  line:     { height: 13, borderRadius: 6, backgroundColor: colors.background },
  lineThin: { height: 10 },
});
