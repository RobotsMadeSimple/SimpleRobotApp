import { useIsWide, useWideContent } from "@/src/components/ui/responsive";
import { ArrowDown, ArrowUp, ArrowUpDown, Plus, Search } from "lucide-react-native";
import { ReactNode, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { CardSkeletons, ProgressiveList } from "@/src/components/ui/AfterPaint";
import { AnimatedPressable } from "@/src/components/ui/AnimatedPressable";
import { BottomSheet } from "@/src/components/ui/BottomSheet";
import { Button, EmptyState, Input, PageHeader, colors, radii, spacing } from "@/src/components/ui/kit";
import type { Crumb } from "@/src/components/ui/kit";

// ── Shared types & helpers ────────────────────────────────────────────────────


/** Aside column width, and the narrowest the list may get beside it before the aside moves below. */
const ASIDE_W = 300;
const MIN_LIST_W = 440;

export type SortKey = "name" | "modified";
export type SortDir = "asc" | "desc";
export type SortState = { key: SortKey; dir: SortDir };

/**
 * The direction a key starts in when you first pick it. Names read best A→Z, while
 * "modified" is nearly always asking "what did I touch last", so it opens newest-first.
 */
const DEFAULT_DIR: Record<SortKey, SortDir> = { name: "asc", modified: "desc" };

/**
 * Every program list opens on last-modified, newest first: what you just saved is what you
 * want to run or edit next (Lucas, 2026-10-26). Tap "Name" for A→Z.
 */
export const defaultSort = (key: SortKey = "modified"): SortState => ({ key, dir: DEFAULT_DIR[key] });

/**
 * Tapping a sort option: a different key switches to it in its natural direction, the
 * key already in use flips instead. Exported so the chips and any keyboard path agree.
 */
export function nextSort(current: SortState, key: SortKey): SortState {
  return current.key === key
    ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
    : { key, dir: DEFAULT_DIR[key] };
}

/**
 * The comparator every program list sorts with. Direction is applied here, once, rather
 * than being baked into each screen's comparator — that is what let the old chips drift
 * into hardcoding "modified" as descending with no way to say otherwise.
 *
 * Accessors are passed in because the lists hold different card shapes.
 */
export function bySort<T>(
  sort: SortState,
  name: (item: T) => string,
  modified: (item: T) => number,
): (a: T, b: T) => number {
  return (a, b) => {
    const base = sort.key === "name"
      ? name(a).localeCompare(name(b))
      : modified(a) - modified(b);
    return sort.dir === "asc" ? base : -base;
  };
}

export function relativeTime(ms: number): string {
  const d    = new Date(ms);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const diff = Date.now() - ms;
  if (diff < 60_000) return "just now";
  if (diff < 86_400_000)
    return `${Math.floor(diff / 3_600_000) > 0
      ? `${Math.floor(diff / 3_600_000)}h ago`
      : `${Math.floor(diff / 60_000)}m ago`} · ${time}`;
  const date = d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `${date} at ${time}`;
}

// ── Layout component ──────────────────────────────────────────────────────────

interface Props {
  title: string;
  /** One-line description of what this list is for — shown under the title. */
  subtitle?: string;
  /** Explicit breadcrumb trail when the route doesn't reflect the hierarchy. */
  crumbs?: Crumb[];
  accentColor: string;
  addLabel: string;
  onAdd: () => void;
  /** The add option's own name in the "new" chooser; default `addLabel`. */
  addOption?: string;
  /** One line under the add option in the "new" chooser (only shown with `moreAdds`). */
  addHint?: string;
  addIcon?: (color: string) => ReactNode;
  /**
   * Other ways to add (e.g. import from a file). With any, the header's New button and the
   * dashed button under the list open a chooser offering them all.
   */
  moreAdds?: { label: string; hint?: string; icon: (color: string) => ReactNode; onPress: () => void }[];
  search: string;
  onSearchChange: (q: string) => void;
  sort: SortState;
  onSortChange: (s: SortState) => void;
  /** True when there is no data at all (before filtering) — shows the empty state. */
  isEmpty: boolean;
  /** The robot has not sent the list yet: shows placeholders instead of the empty state. */
  loading?: boolean;
  /** True when filtered results exist — shows children. False shows the "no results" state. */
  hasResults: boolean;
  emptyIcon: ReactNode;
  emptyTitle: string;
  emptySubtitle: string;
  /** Optional overlay rendered before the header (e.g. NotConnectedOverlay). */
  topOverlay?: ReactNode;
  /**
   * A KPI/stat strip rendered full-width at the TOP of the content, above the
   * toolbar and list, on every width. Pass the tiles wrapped in your own row
   * View. Preferred over `aside` for at-a-glance page counts.
   */
  headerStats?: ReactNode;
  /**
   * Summary/reference content (StatTiles, camera lists). Wide screens park it
   * in a right-hand column beside the list so the extra width carries data
   * instead of whitespace. Deliberately NOT rendered on narrow screens, where
   * it would push the list itself below the fold.
   */
  aside?: ReactNode;
  children?: ReactNode;
}

export function ProgramListLayout({
  title, subtitle, crumbs, accentColor, addLabel, addOption = addLabel, addHint, addIcon, onAdd, moreAdds,
  search, onSearchChange, sort, onSortChange,
  isEmpty, loading, hasResults, emptyIcon, emptyTitle, emptySubtitle,
  topOverlay, headerStats, aside, children,
}: Props) {
  const activeChipBg = accentColor + "22"; // ~13 % opacity tint
  const wideContent = useWideContent();
  const isWide = useIsWide();
  // The aside column only goes beside the list when the list keeps a readable width next to it
  // (a wide window can still have a narrow content area once the sidebar nav takes its share).
  const [bodyWidth, setBodyWidth] = useState(0);
  const asideBeside = bodyWidth >= ASIDE_W + spacing.lg + MIN_LIST_W + spacing.lg * 2;
  const [chooser, setChooser] = useState(false);
  // With several ways to add, "New" asks which one; otherwise it adds straight away.
  const pressAdd = moreAdds?.length ? () => setChooser(true) : onAdd;
  const choose = (fn: () => void) => { setChooser(false); setTimeout(fn, 200); };

  // Search + sort. Wide puts them on one line inside the content gutter; narrow
  // keeps them in a sticky surface bar directly under the header.
  const toolbar = (
    <View style={[s.toolbarInner, isWide && s.toolbarInnerWide]}>
      <View style={isWide ? s.searchWide : undefined}>
        <Input
          icon={<Search size={15} color={colors.textFaint} />}
          clearable
          placeholder="Search…"
          value={search}
          onChangeText={onSearchChange}
          autoCapitalize="none"
          returnKeyType="search"
          style={s.searchInput}
        />
      </View>

      <View style={s.sortRow}>
        <ArrowUpDown size={13} color={colors.textFaint} />
        <Text style={s.sortLabel}>SORT</Text>
        {(["name", "modified"] as SortKey[]).map(key => {
          const active = sort.key === key;
          // An inactive chip previews the direction it would land in, so the arrow is
          // always there. That keeps the chip from resizing as the selection moves and
          // makes the second tap — the one that flips it — discoverable.
          const dir   = active ? sort.dir : DEFAULT_DIR[key];
          const Arrow = dir === "asc" ? ArrowUp : ArrowDown;
          return (
            <TouchableOpacity
              key={key}
              style={[s.sortChip, active && { backgroundColor: activeChipBg }]}
              onPress={() => onSortChange(nextSort(sort, key))}
              hitSlop={6}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`Sort by ${key === "name" ? "name" : "last modified"}, ${
                dir === "asc" ? "ascending" : "descending"}${active ? "" : " — currently off"}`}
            >
              <Text style={[s.sortChipText, active && { color: accentColor }]}>
                {key === "name" ? "Name" : "Modified"}
              </Text>
              <Arrow size={12} strokeWidth={2.5} color={active ? accentColor : colors.borderStrong} />
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  const list = loading ? <CardSkeletons /> : isEmpty ? (
    <EmptyState icon={emptyIcon} title={emptyTitle} subtitle={emptySubtitle} />
  ) : !hasResults ? (
    <EmptyState
      icon={<Search size={32} color={colors.textFaint} />}
      title="No Results"
      subtitle={`Nothing matches "${search}".`}
    />
  ) : <ProgressiveList>{children}</ProgressiveList>;

  // Dashed "add" CTA — the thumb-reachable primary action at the end of the list
  // on narrow screens (wide screens also get one in the header).
  const addCta = (
    <Button
      variant="dashed"
      label={addLabel}
      icon={<Plus size={16} color={accentColor} />}
      style={[s.addCard, { borderColor: accentColor }]}
      textStyle={{ color: accentColor }}
      onPress={pressAdd}
    />
  );

  const chooserOption = (label: string, hint: string | undefined, icon: ReactNode, onPress: () => void) => (
    <AnimatedPressable key={label} style={s.option} onPress={() => choose(onPress)} accessibilityRole="button" accessibilityLabel={label}>
      <View style={[s.optionIcon, { backgroundColor: activeChipBg }]}>{icon}</View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.optionLabel}>{label}</Text>
        {!!hint && <Text style={s.optionHint}>{hint}</Text>}
      </View>
    </AnimatedPressable>
  );

  return (
    <View style={s.root}>
      {topOverlay}

      <PageHeader
        title={title}
        subtitle={subtitle}
        crumbs={crumbs}
        right={
          <Button
            size="sm"
            label={isWide ? addLabel : "New"}
            icon={<Plus size={15} color={colors.onAccent} />}
            style={{ backgroundColor: accentColor }}
            onPress={pressAdd}
          />
        }
      />

      {!!moreAdds?.length && (
        <BottomSheet visible={chooser} onClose={() => setChooser(false)} title={addLabel}>
          <View style={s.options}>
            {chooserOption(addOption, addHint, addIcon?.(accentColor) ?? <Plus size={18} color={accentColor} />, onAdd)}
            {moreAdds.map(a => chooserOption(a.label, a.hint, a.icon(accentColor), a.onPress))}
          </View>
        </BottomSheet>
      )}

      {!isWide && <View style={s.toolbarBar}>{toolbar}</View>}

      <ScrollView
        style={s.scroll}
        contentContainerStyle={[s.content, wideContent]}
        showsVerticalScrollIndicator={false}
        onLayout={e => setBodyWidth(e.nativeEvent.layout.width)}
      >
        {headerStats}

        {isWide && toolbar}

        {isWide && aside && asideBeside ? (
          <View style={s.wideRow}>
            <View style={s.wideMain}>
              {list}
              {addCta}
            </View>
            <View style={s.wideAside}>{aside}</View>
          </View>
        ) : (
          <>
            {list}
            {addCta}
            {/* Wide window but too little room beside the list: the aside sits under it instead. */}
            {isWide && aside ? <View style={s.asideBelow}>{aside}</View> : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  options: { gap: spacing.sm, paddingBottom: spacing.md },
  option: {
    flexDirection: "row", alignItems: "center", gap: spacing.md,
    padding: spacing.md, borderRadius: radii.lg,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  optionIcon:  { width: 40, height: 40, borderRadius: radii.md, alignItems: "center", justifyContent: "center" },
  optionLabel: { fontSize: 15, fontWeight: "600", color: colors.text },
  optionHint:  { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  root:    { flex: 1, backgroundColor: colors.background },
  scroll:  { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },

  // Wide: list on the left, summary/reference column on the right.
  wideRow:   { flexDirection: "row", gap: spacing.lg, alignItems: "flex-start" },
  wideMain:  { flex: 1, gap: spacing.md, minWidth: 0 },
  wideAside: { width: ASIDE_W, gap: spacing.md },
  asideBelow: { gap: spacing.md, marginTop: spacing.sm },

  toolbarBar: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm + 2,
    paddingBottom: spacing.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.background,
  },
  toolbarInner:     { gap: spacing.sm },
  toolbarInnerWide: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  searchWide:       { flex: 1 },
  searchInput: {
    fontSize: 14,
    color: colors.text,
  },
  sortRow:      { flexDirection: "row", alignItems: "center", gap: spacing.sm - 2 },
  sortLabel:    { fontSize: 10, fontWeight: "700", color: colors.textFaint, letterSpacing: 0.5, marginRight: 1 },
  sortChip: {
    flexDirection: "row", alignItems: "center", gap: 4,
    minHeight: 36,
    paddingLeft: spacing.md, paddingRight: spacing.sm + 1, paddingVertical: spacing.xs + 1,
    borderRadius: radii.pill, backgroundColor: colors.background,
  },
  sortChipText: { fontSize: 12, fontWeight: "600", color: colors.textMuted },

  addCard: {
    borderWidth: 1.5,
    borderRadius: radii.lg,
    paddingVertical: spacing.md + 2,
  },
});
