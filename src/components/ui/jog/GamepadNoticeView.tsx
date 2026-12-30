import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { colors, radii, shadows, spacing } from "@/src/components/ui/kit";
import type { GamepadNotice } from "./useGamepadActions";

/** What a gamepad button just did (or why it did nothing), floating over the top of the jog pad. */
export function GamepadNoticeView({ notice }: { notice: GamepadNotice | null }) {
  if (!notice) return null;
  return (
    <View style={styles.wrap} pointerEvents="none">
      <View style={[styles.pill, notice.tone === "warn" && styles.warn]} accessibilityLiveRegion="polite">
        <Text style={styles.text} numberOfLines={2}>{notice.text}</Text>
        {notice.holdMs != null && <HoldBar key={notice.id} ms={notice.holdMs} />}
      </View>
    </View>
  );
}

function HoldBar({ ms }: { ms: number }) {
  const fill = useSharedValue(0);
  useEffect(() => {
    fill.value = withTiming(1, { duration: ms, easing: Easing.linear });
  }, [fill, ms]);
  const style = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }));
  return <View style={styles.track}><Animated.View style={[styles.fill, style]} /></View>;
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", top: spacing.xs, left: spacing.md, right: spacing.md, alignItems: "center", zIndex: 10 },
  pill: {
    maxWidth: 380,
    backgroundColor: colors.surfaceDark,
    borderRadius: radii.md,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
    ...shadows.raised,
  },
  warn: { backgroundColor: colors.warning },
  text: { color: colors.onSurfaceDark, fontSize: 14, fontWeight: "600", textAlign: "center" },
  track: { height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.25)", overflow: "hidden", minWidth: 160 },
  fill: { height: 4, backgroundColor: colors.accentBright },
});
