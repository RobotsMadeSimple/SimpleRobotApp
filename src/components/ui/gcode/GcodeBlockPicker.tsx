import React from "react";
import { GroupedPickerModal, type PickerGroup } from "@/src/components/ui/vision-editor/GroupedPickerModal";
import { GCODE_GROUPS, GCODE_THEME, type GcodeBlockType, type GcodeGroup, searchGcodeBlocks } from "./gcodeBlockTypes";

const toPicker = ({ blocks, ...g }: GcodeGroup): PickerGroup => ({
  ...g,
  items: blocks.map(b => ({ key: b.kind, label: b.label, description: b.desc, icon: GCODE_THEME[b.kind].icon, code: b.codes.slice(0, 2).join(" ") })),
});
const GROUPS = GCODE_GROUPS.map(toPicker);
const filter = (query: string) => searchGcodeBlocks(query).map(toPicker);

/** Add Step for G-code: a category first, then its blocks, like the program builder's picker. */
export function GcodeBlockPicker({ visible, onPick, onClose }: {
  visible: boolean;
  onPick: (block: GcodeBlockType) => void;
  onClose: () => void;
}) {
  return (
    <GroupedPickerModal visible={visible} title="Add Step" searchPlaceholder="Search by name or code…" noun="block"
      groups={GROUPS} filter={filter} onClose={onClose}
      onPick={kind => { const b = GCODE_GROUPS.flatMap(g => g.blocks).find(x => x.kind === kind); if (b) onPick(b); }} />
  );
}
