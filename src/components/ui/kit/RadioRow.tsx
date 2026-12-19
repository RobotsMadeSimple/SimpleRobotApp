import { ReactNode } from "react";
import { Pressable, StyleProp, StyleSheet, Text, View, ViewStyle } from "react-native";

import { AnimatedPressable } from "@/src/components/ui/AnimatedPressable";
import { withHaptic } from "@/src/components/ui/haptics";
import { colors, spacing, type } from "./theme";

type Props = {
  title: string;
  subtitle?: string;
  selected: boolean;
  onPress: () => void;
  /**
   * When set, the radio indicator becomes its own tap target that calls this,
   * while a press on the rest of the row calls `onPress` (e.g. open the editor).
   * Omit to keep the whole row — radio included — bound to `onPress`.
   */
  onRadioPress?: () => void;
  /** Trailing accessory (chip, edit/delete buttons). */
  right?: ReactNode;
  /** Leading accessory shown between the radio and the title (e.g. a thumbnail). */
  left?: ReactNode;
  /** Optional custom subtitle node in place of `subtitle` (e.g. mono coordinates). */
  subtitleNode?: ReactNode;
  /** Selected-state color when the page's identity isn't the accent blue (e.g. accents.purple). */
  tint?: string;
  style?: StyleProp<ViewStyle>;
};

/**
 * Flat selectable row with a radio indicator — active tool/local pickers,
 * base-point pickers. Stack inside a Card with Dividers.
 */
export function RadioRow({ title, subtitle, subtitleNode, selected, onPress, onRadioPress, right, left, tint, style }: Props) {
  const activeColor = tint ?? colors.accent;
  const radio = (
    <View style={[styles.radio, selected && { borderColor: activeColor }]}>
      {selected && <View style={[styles.radioDot, { backgroundColor: activeColor }]} />}
    </View>
  );
  return (
    <AnimatedPressable
      style={[styles.row, style]}
      onPress={withHaptic("selection", onPress)}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
    >
      {onRadioPress ? (
        <Pressable
          onPress={withHaptic("selection", onRadioPress)}
          hitSlop={10}
          accessibilityRole="radio"
          accessibilityState={{ selected }}
          accessibilityLabel={`Set ${title} active`}
        >
          {radio}
        </Pressable>
      ) : (
        radio
      )}
      {left}
      <View style={styles.body}>
        <Text style={[type.title, selected && { color: activeColor }]} numberOfLines={1}>
          {title}
        </Text>
        {subtitleNode ??
          (!!subtitle && <Text style={[type.subtitle, styles.sub]} numberOfLines={1}>{subtitle}</Text>)}
      </View>
      {right}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  body: { flex: 1 },
  sub:  { marginTop: 2 },
});
