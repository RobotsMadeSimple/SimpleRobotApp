import React, { memo } from "react";
import { type LayoutChangeEvent, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Check, Copy, MoreVertical, Power, Trash2 } from "lucide-react-native";
import { sharedStyles } from "@/src/components/ui/builder/builderStyles";
import { DragHandle, type DragHandlers, InsertDivider } from "@/src/components/ui/builder/StepRow";
import { colors } from "@/src/components/ui/kit";
import { blockOf, type GcodeRow } from "@/src/services/gcodeBlocks";
import { GCODE_THEME } from "./gcodeBlockTypes";

/** Kept the same object for the page's life, so a row redraws only when its own line changes. */
export type GcodeRowActions = DragHandlers & {
  edit: (row: GcodeRow) => void;
  copy: (row: GcodeRow) => void;
  more: (row: GcodeRow) => void;
  toggle: (row: GcodeRow) => void;
  select: (id: string) => void;
  /** Asks first, then removes the line. */
  remove: (row: GcodeRow) => void;
  startSelect: (id: string) => void;
  insertAfter: (id: string) => void;
  pasteAfter: (id: string) => void;
  layout: (id: string, e: LayoutChangeEvent) => void;
};

/** What the command adds to a card's height; the list needs it to know where every row is. */
export const CODE_LINE_HEIGHT = 20;

/** One line of G-code as a step card (same look as the program builder's StepRow). */
export const GcodeLineRow = memo(function GcodeLineRow({ row, actions, problem, selectMode, selected, dragged, dropAt, dragging, canPaste, isLast, searchHit, compact }: {
  row: GcodeRow;
  actions: GcodeRowActions;
  /** Why this line stops the program. */
  problem?: string;
  selectMode: boolean;
  selected: boolean;
  dragged: boolean;
  dropAt: "above" | "below" | null;
  dragging: boolean;
  canPaste: boolean;
  isLast: boolean;
  searchHit: boolean;
  /** Little room: leave Copy to the ⋮ menu. */
  compact: boolean;
}) {
  const { disabled } = row;
  const block = blockOf(row);
  const theme = GCODE_THEME[block.kind];
  return (
    <View onLayout={e => actions.layout(row.id, e)}
      style={[dragged && sharedStyles.draggingItem, dropAt === "above" && sharedStyles.dropTargetItemTop, dropAt === "below" && sharedStyles.dropTargetItemBottom]}>
      <View style={[
        sharedStyles.stepCard, { borderLeftColor: theme.color },
        !!problem && sharedStyles.stepCardError,
        selected && sharedStyles.stepCardSelected,
        disabled && sharedStyles.stepCardDisabled,
        searchHit && { backgroundColor: "#fef9c3" },
      ]}>
        <TouchableOpacity style={sharedStyles.stepCardHeader} activeOpacity={0.75} delayLongPress={300}
          onPress={() => (selectMode ? actions.select(row.id) : actions.edit(row))} onLongPress={() => actions.startSelect(row.id)}>
          {selectMode ? (
            <View style={sharedStyles.dragHandle}>
              <View style={[sharedStyles.selectCheckbox, selected && sharedStyles.selectCheckboxOn]}>
                {selected && <Check size={13} color={colors.onAccent} strokeWidth={3} />}
              </View>
            </View>
          ) : <DragHandle stepId={row.id} onStart={actions.onStart} onMove={actions.onMove} onEnd={actions.onEnd} />}
          <View style={[sharedStyles.stepCardIcon, { backgroundColor: theme.soft }]}><theme.icon size={18} color={theme.color} /></View>
          <View style={sharedStyles.stepCardText}>
            <Text style={[sharedStyles.stepCardType, { color: theme.color }]} numberOfLines={1}>
              {row.number} · {block.title.toUpperCase()}{disabled ? " · DISABLED" : ""}
            </Text>
            <Text style={[sharedStyles.stepCardName, s.name, !block.code && block.kind !== "comment" && s.nameCode, disabled && sharedStyles.stepCardStruck]} numberOfLines={block.kind === "comment" ? 3 : 1}>
              {block.name || "Empty comment"}
            </Text>
            {!!block.code && <Text style={[s.code, disabled && sharedStyles.stepCardStruck]} numberOfLines={1}>{block.code}</Text>}
            {block.details.map((d, i) => <Text key={i} style={sharedStyles.stepCardDetail} numberOfLines={1}>{d}</Text>)}
            {row.ended && !disabled && block.kind !== "comment" && <Text style={sharedStyles.stepCardStatus}>Never runs: it is after the End</Text>}
            {!!problem && <Text style={[sharedStyles.stepCardDetail, { color: colors.danger }]}>{problem}</Text>}
          </View>
          {!selectMode && (
            <>
              {/* Disable lives in the ⋮ menu; a disabled line shows the button, to turn it back on. */}
              {disabled && block.kind !== "comment" && (
                <TouchableOpacity onPress={() => actions.toggle(row)} hitSlop={8} style={sharedStyles.cardAction} activeOpacity={0.7}
                  accessibilityRole="button" accessibilityLabel="Enable step">
                  <Power size={15} color={colors.danger} />
                </TouchableOpacity>
              )}
              {!compact && (
                <TouchableOpacity onPress={() => actions.copy(row)} hitSlop={8} style={sharedStyles.cardAction} activeOpacity={0.7}
                  accessibilityRole="button" accessibilityLabel="Copy step">
                  <Copy size={15} color={colors.textFaint} />
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={() => actions.remove(row)} hitSlop={8} style={sharedStyles.cardAction} activeOpacity={0.7}
                accessibilityRole="button" accessibilityLabel="Delete step">
                <Trash2 size={15} color={colors.textFaint} />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => actions.more(row)} hitSlop={8} style={sharedStyles.cardAction} activeOpacity={0.7}
                accessibilityRole="button" accessibilityLabel="Step actions">
                <MoreVertical size={16} color={colors.textFaint} />
              </TouchableOpacity>
            </>
          )}
        </TouchableOpacity>
      </View>
      {!isLast && (
        <InsertDivider onPress={() => actions.insertAfter(row.id)} onPaste={canPaste ? () => actions.pasteAfter(row.id) : undefined} disabled={dragging} />
      )}
    </View>
  );
});

const MONO = Platform.select({ ios: "Menlo", default: "monospace" });

const s = StyleSheet.create({
  name: { lineHeight: 21 }, // the same for words and code, and tall enough that the icon never sets the row height
  nameCode: { fontFamily: MONO, fontSize: 13.5 },
  code: {
    marginTop: 2, lineHeight: 17, fontSize: 12.5, color: colors.textSecondary,
    fontFamily: MONO,
  },
});
