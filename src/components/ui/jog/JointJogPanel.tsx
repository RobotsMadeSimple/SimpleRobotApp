import { JogButton } from "@/src/components/ui/JogButton";
import { colors, radii } from "@/src/components/ui/kit";
import { ChevronDown, ChevronUp } from "lucide-react-native";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useState } from "react";

export type JointAxis = "j1" | "j2" | "j3" | "j4";

const JOINTS: { key: JointAxis; label: string }[] = [
  { key: "j1", label: "J1" },
  { key: "j2", label: "J2" },
  { key: "j3", label: "J3" },
  { key: "j4", label: "J4" },
];

type Props = {
  onStart:    (joint: JointAxis, direction: 1 | -1) => void;
  onStopAxis: (joint: JointAxis, direction: 1 | -1) => void;
  /** When set, buttons shrink so a column (two buttons + label) fits this height. */
  maxHeight?: number;
};

/**
 * Joint jog panel — 4 columns of up/down buttons, one per joint.
 * J1 = base rotation, J2 = shoulder, J3 = elbow, J4 = EOAT.
 */
export function JointJogPanel({ onStart, onStopAxis, maxHeight }: Props) {
  const { width: winWidth } = useWindowDimensions();
  // Size from the panel's own width, not the window's: on web / wide layouts the jog column is far
  // narrower than the window, and window-sized buttons left no room for the gaps between columns.
  const [width, setWidth] = useState<number | null>(null);

  // 4 equal columns with GAP px between them. On short screens also cap by height — a column is
  // two buttons plus the axis label.
  const colWidth   = width != null ? (width - GAP * 3) / 4 : (winWidth - 24 - GAP * 3) / 4;
  const buttonSize = Math.min(Math.floor(colWidth), 80, maxHeight ? (maxHeight - 50) / 2.2 : Infinity);
  const iconSize   = Math.round(buttonSize * 0.45);

  return (
    <View style={styles.grid} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
      {JOINTS.map(({ key, label }) => (
        <View key={key} style={styles.column}>
          {/* Up */}
          <JogButton
            label={`+${label}`}
            icon={<ChevronUp size={iconSize} color={colors.textMuted} />}
            iconPosition="above"
            onStart={() => onStart(key,  1)}
            onStop={() => onStopAxis(key, 1)}
            size={buttonSize}
          />

          {/* Axis label */}
          <View style={styles.labelWrap}>
            <Text style={styles.axisLabel}>{label}</Text>
          </View>

          {/* Down */}
          <JogButton
            label={`-${label}`}
            icon={<ChevronDown size={iconSize} color={colors.textMuted} />}
            iconPosition="below"
            onStart={() => onStart(key, -1)}
            onStop={() => onStopAxis(key, -1)}
            size={buttonSize}
          />
        </View>
      ))}
    </View>
  );
}

const GAP = 8;

const styles = StyleSheet.create({
  grid: {
    flexDirection: "row",
    justifyContent: "center",
    gap:            GAP,
    alignItems:     "center",
    width:          "100%",
  },
  column: {
    alignItems: "center",
    gap:        8,
  },
  labelWrap: {
    paddingVertical:   4,
    paddingHorizontal: 10,
    backgroundColor:   colors.background,
    borderRadius:      radii.sm,
  },
  axisLabel: {
    fontSize:   13,
    fontWeight: "700",
    color:      colors.textSecondary,
    letterSpacing: 0.5,
  },
});
