import React from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import {
  Anchor, Barcode, Check, Circle, Contrast, CornerDownRight, Crosshair, Droplets, Eraser, Haze, Hexagon,
  Image as ImageIcon, Minus, MoveHorizontal, Palette, Pipette, QrCode, Rainbow, Ruler, ScanLine, ScanSearch,
  Shapes, Shrink, Sparkles, SquareDashed, Spline, Sun, SunMedium, SunMoon, TriangleRight,
} from "lucide-react-native";
import { BottomSheet } from "@/src/components/ui/BottomSheet";
import { accents, colors, spacing } from "@/src/components/ui/kit";
import {
  BARCODE_FORMAT_OPTIONS, FILTER_META, FILTER_TYPES, TOOL_CATEGORIES, TOOL_META, TOOL_TYPES,
  type FilterType, type ToolCategory, type VisionToolType,
} from "@/src/models/visionTools";
import { GroupedPickerModal, type PickerGroup } from "./GroupedPickerModal";
import { ves } from "./visionEditorStyles";

type IconC = React.ComponentType<{ size?: number; color?: string }>;

const TOOL_ICONS: Record<VisionToolType, IconC> = {
  findLine: Minus, findCorner: CornerDownRight, findCircle: Circle, blob: ScanSearch, contourMatch: Shapes,
  patternMatch: ImageIcon, aruco: QrCode, makeFixture: Anchor,
  caliper: MoveHorizontal, distance: Ruler, angle: TriangleRight, corners: Crosshair, lines: Spline,
  pixelCount: Palette, intensity: Sun, edgePixels: ScanLine, polygon: Hexagon,
  barcode: Barcode,
};

/** Accent / soft fill per tool category. */
export const CATEGORY_TINT: Record<ToolCategory, { fg: string; bg: string }> = {
  locate:   { fg: accents.cyan,   bg: accents.cyanSoft },
  measure:  { fg: accents.purple, bg: accents.purpleSoft },
  presence: { fg: colors.success, bg: colors.successSoft },
  read:     { fg: colors.accent,  bg: colors.accentSoft },
};

export function ToolIcon({ type, size = 18, color }: { type: VisionToolType; size?: number; color?: string }) {
  const Icon = TOOL_ICONS[type] ?? ScanSearch;
  return <Icon size={size} color={color ?? CATEGORY_TINT[TOOL_META[type]?.category ?? "locate"].fg} />;
}

export function ToolTile({ type, size = 36 }: { type: VisionToolType; size?: number }) {
  const tint = CATEGORY_TINT[TOOL_META[type]?.category ?? "locate"];
  return (
    <View style={[ves.typePickerIcon, { width: size, height: size, backgroundColor: tint.bg }]}>
      <ToolIcon type={type} size={Math.round(size / 2)} />
    </View>
  );
}

const CATEGORY_ICONS: Record<ToolCategory, IconC> = { locate: Crosshair, measure: Ruler, presence: ScanSearch, read: QrCode };

const TOOL_GROUPS: PickerGroup[] = TOOL_CATEGORIES.map(cat => ({
  key: cat.id, label: cat.label, description: cat.description, icon: CATEGORY_ICONS[cat.id],
  color: CATEGORY_TINT[cat.id].fg, soft: CATEGORY_TINT[cat.id].bg,
  items: TOOL_TYPES.filter(t => TOOL_META[t].category === cat.id)
    .map(t => ({ key: t, label: TOOL_META[t].label, description: TOOL_META[t].description, icon: TOOL_ICONS[t] ?? ScanSearch })),
}));

/** "Add tool": the catalogue grouped Locate / Measure / Presence & count / Read, searchable. */
export function ToolTypePicker({ visible, onSelect, onClose }: {
  visible: boolean;
  onSelect: (type: VisionToolType) => void;
  onClose: () => void;
}) {
  return (
    <GroupedPickerModal visible={visible} title="Add Tool" searchPlaceholder="Search all tools…" noun="tool"
      groups={TOOL_GROUPS} onPick={k => onSelect(k as VisionToolType)} onClose={onClose} />
  );
}

// ── Filters ──────────────────────────────────────────────────────────────────

/** An icon per filter that hints at what it does to the image. */
export const FILTER_ICONS: Record<FilterType, IconC> = {
  channel: Rainbow, colorMask: Pipette,
  blur: Droplets, median: Eraser, backgroundRemove: Haze,
  threshold: Contrast, morph: Shrink, edges: SquareDashed,
  contrast: SunMedium, invert: SunMoon,
};

type FilterGroupKey = "colour" | "clean" | "bw" | "tone";
const FILTER_GROUP_DEFS: { key: FilterGroupKey; label: string; description: string; icon: IconC; color: string; soft: string; types: FilterType[] }[] = [
  { key: "colour", label: "Colour", description: "Pick out a colour or a single channel", icon: Palette, color: accents.pink, soft: accents.pinkSoft, types: ["channel", "colorMask"] },
  { key: "clean", label: "Smooth & clean", description: "Calm noise, remove speckle and even out the lighting", icon: Sparkles, color: accents.cyan, soft: accents.cyanSoft, types: ["blur", "median", "backgroundRemove"] },
  { key: "bw", label: "Black & white", description: "Turn the image into shapes and edges, and tidy those shapes", icon: Contrast, color: accents.purple, soft: accents.purpleSoft, types: ["threshold", "morph", "edges"] },
  { key: "tone", label: "Brightness", description: "Brighten, add contrast or swap dark and light", icon: Sun, color: accents.orange, soft: accents.orangeSoft, types: ["contrast", "invert"] },
];

/** Group colours by filter type, so the layer's filter list can tint its tiles to match the picker. */
export const FILTER_TINT: Record<FilterType, { fg: string; bg: string }> = Object.fromEntries(
  FILTER_GROUP_DEFS.flatMap(g => g.types.map(t => [t, { fg: g.color, bg: g.soft }])),
) as Record<FilterType, { fg: string; bg: string }>;

const FILTER_GROUPS: PickerGroup[] = FILTER_GROUP_DEFS.map(g => ({
  key: g.key, label: g.label, description: g.description, icon: g.icon, color: g.color, soft: g.soft,
  items: g.types.filter(t => FILTER_TYPES.includes(t))
    .map(t => ({ key: t, label: FILTER_META[t].label, description: FILTER_META[t].description, icon: FILTER_ICONS[t] })),
}));

export function FilterIcon({ type, size = 18 }: { type: FilterType; size?: number }) {
  const Icon = FILTER_ICONS[type] ?? SunMedium;
  return <Icon size={size} color={FILTER_TINT[type]?.fg ?? accents.orange} />;
}

/** "Add filter": filters grouped by what they do, each with its icon, searchable. */
export function FilterTypePicker({ visible, onSelect, onClose }: {
  visible: boolean;
  onSelect: (type: FilterType) => void;
  onClose: () => void;
}) {
  return (
    <GroupedPickerModal visible={visible} title="Add Filter" searchPlaceholder="Search all filters…" noun="filter"
      groups={FILTER_GROUPS} onPick={k => onSelect(k as FilterType)} onClose={onClose} />
  );
}

/** Barcode format multi-select. Empty = every format. */
export function FormatPickerSheet({ visible, selected, onToggle, onClose }: {
  visible: boolean;
  selected: string[];
  onToggle: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Barcode Formats">
      <Text style={{ fontSize: 12, color: colors.textMuted, marginBottom: spacing.sm }}>
        Leave all unchecked to read every supported format
      </Text>
      <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 320 }}>
        {BARCODE_FORMAT_OPTIONS.map(f => {
          const active = selected.includes(f.id);
          return (
            <TouchableOpacity key={f.id} style={[ves.sheetRow, active && ves.sheetRowActive]} onPress={() => onToggle(f.id)}>
              <View style={{ flex: 1 }}><Text style={ves.sheetRowName}>{f.label}</Text></View>
              {active && <Check size={16} color={colors.accent} />}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </BottomSheet>
  );
}

/** Generic single-choice sheet of { id, title, subtitle } rows, with an optional "none" row. */
export function ChoiceSheet({ visible, title, hint, rows, selected, noneLabel, onSelect, onClose }: {
  visible: boolean;
  title: string;
  hint?: string;
  rows: { id: string; title: string; subtitle?: string; disabled?: boolean }[];
  selected: string | null;
  noneLabel?: string;
  onSelect: (id: string | null) => void;
  onClose: () => void;
}) {
  const all = noneLabel ? [{ id: "", title: noneLabel }, ...rows] : rows;
  return (
    <BottomSheet visible={visible} onClose={onClose} title={title}>
      {!!hint && <Text style={{ fontSize: 12, color: colors.textMuted, marginBottom: spacing.sm }}>{hint}</Text>}
      <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 380 }}>
        {all.length === 0 && <Text style={ves.sheetEmpty}>Nothing to choose yet</Text>}
        {all.map(r => {
          const active = (selected ?? "") === r.id;
          const disabled = "disabled" in r && !!r.disabled;
          return (
            <TouchableOpacity
              key={r.id || "none"}
              style={[ves.sheetRow, active && ves.sheetRowActive, disabled && { opacity: 0.4 }]}
              disabled={disabled}
              onPress={() => { onSelect(r.id || null); onClose(); }}
            >
              <View style={{ flex: 1 }}>
                <Text style={ves.sheetRowName}>{r.title}</Text>
                {"subtitle" in r && !!r.subtitle && <Text style={ves.sheetRowSub}>{r.subtitle}</Text>}
              </View>
              {active && <Check size={16} color={colors.accent} />}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </BottomSheet>
  );
}
