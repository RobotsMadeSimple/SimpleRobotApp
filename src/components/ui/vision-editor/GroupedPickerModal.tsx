import React, { useMemo, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { ChevronLeft, Search, X } from "lucide-react-native";
import { ms } from "@/src/components/ui/builder/builderStyles";
import { pickerTileWidth, pt } from "@/src/components/ui/builder/StepTypePicker";
import { usePaneLayout } from "@/src/components/ui/responsive";
import { colors, spacing } from "@/src/components/ui/kit";
import { useKeyboardStableCard } from "@/src/platform/keyboard";

const MONO = Platform.select({ ios: "Menlo", default: "monospace" });

type IconC = React.ComponentType<{ size?: number; color?: string }>;

export type PickerItem = {
  key: string; label: string; description: string; icon: IconC;
  /** Shown in monospace under the description, such as the code it writes. */
  code?: string;
};
export type PickerGroup = { key: string; label: string; description: string; icon: IconC; color: string; soft: string; items: PickerItem[] };

/**
 * A searchable, grouped picker laid out like the program editor's Add Step modal: a grid of group
 * tiles → tap one for its items (with a back arrow and the group's description), and a search box
 * that lists matching items from every group, each tagged with its group.
 */
export function GroupedPickerModal({ visible, title, searchPlaceholder, noun, groups, filter, onPick, onClose }: {
  visible: boolean;
  title: string;
  searchPlaceholder: string;
  /** Singular word for the count lines ("tool", "filter"). */
  noun: string;
  groups: PickerGroup[];
  /** Which items match a search (lower case), in place of matching on names and descriptions. */
  filter?: (query: string) => PickerGroup[];
  onPick: (key: string) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [gridWidth, setGridWidth] = useState(360);
  const paneLayout = usePaneLayout();
  const isWide = paneLayout !== "single";
  const cols = paneLayout === "desktop" ? 4 : paneLayout === "split" ? 3 : 2;
  const tileWidth = pickerTileWidth(gridWidth, cols);

  const { scrollRef, onScroll, onCardLayout, cardStyle, contentPaddingBottom } = useKeyboardStableCard(visible);

  // Each opening starts fresh: no search, back at the group grid.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) { setSearch(""); setActiveKey(null); }
  }

  const q = search.trim().toLowerCase();
  const results = useMemo(() => {
    if (!q) return null;
    if (filter) return filter(q).flatMap(g => g.items.map(i => ({ item: i, group: g })));
    return groups.flatMap(g => g.items
      .filter(i => i.label.toLowerCase().includes(q) || i.description.toLowerCase().includes(q) || g.label.toLowerCase().includes(q))
      .map(i => ({ item: i, group: g })));
  }, [q, groups, filter]);
  const active = activeKey ? groups.find(g => g.key === activeKey) ?? null : null;
  const plural = (n: number) => `${n} ${noun}${n !== 1 ? "s" : ""}`;

  const itemTile = (i: PickerItem, g: PickerGroup, showGroup = false) => {
    const Icon = i.icon;
    return (
      <TouchableOpacity
        key={`${g.key}/${i.key}`}
        style={[pt.tile, { width: tileWidth }]}
        onPress={() => { onClose(); onPick(i.key); }}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Add ${i.label}`}
      >
        <View style={[pt.tileIcon, { backgroundColor: g.soft }]}><Icon size={20} color={g.color} /></View>
        <Text style={[pt.tileLabel, { color: g.color }]} numberOfLines={2}>{i.label}</Text>
        <Text style={pt.tileSub} numberOfLines={3}>{i.description}</Text>
        {!!i.code && <Text style={{ fontSize: 12, fontWeight: "600", color: colors.textSecondary, fontFamily: MONO }}>{i.code}</Text>}
        {showGroup && (
          <View style={[pt.catTag, { backgroundColor: g.soft }]}>
            <Text style={[pt.catTagText, { color: g.color }]} numberOfLines={1}>{g.label}</Text>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  const groupTile = (g: PickerGroup) => {
    const Icon = g.icon;
    return (
      <TouchableOpacity
        key={g.key}
        style={[pt.catTile, { width: tileWidth }]}
        onPress={() => setActiveKey(g.key)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`${g.label} — ${plural(g.items.length)}`}
      >
        <View style={[pt.catTileIcon, { backgroundColor: g.soft }]}><Icon size={22} color={g.color} /></View>
        <Text style={[pt.catTileLabel, { color: g.color }]} numberOfLines={2}>{g.label}</Text>
        <Text style={pt.catTileCount}>{plural(g.items.length)}</Text>
      </TouchableOpacity>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={pt.overlay} onPress={onClose}>
        <Pressable onLayout={onCardLayout} style={[pt.card, isWide && pt.cardWide, cardStyle]} onPress={() => {}}>
          <View style={ms.header}>
            {active && !q ? (
              <TouchableOpacity style={pt.backRow} onPress={() => setActiveKey(null)} hitSlop={8} activeOpacity={0.7}
                accessibilityRole="button" accessibilityLabel="Back to groups">
                <ChevronLeft size={18} color={colors.textMuted} />
                <Text style={ms.title} numberOfLines={1}>{active.label}</Text>
              </TouchableOpacity>
            ) : (
              <Text style={ms.title}>{title}</Text>
            )}
            <TouchableOpacity onPress={onClose} hitSlop={12} activeOpacity={0.7} accessibilityLabel="Close">
              <X size={18} color={colors.textFaint} />
            </TouchableOpacity>
          </View>

          <View style={pt.searchBar}>
            <Search size={14} color={colors.textFaint} />
            <TextInput
              style={pt.searchInput}
              value={search}
              onChangeText={setSearch}
              placeholder={searchPlaceholder}
              placeholderTextColor={colors.textFaint}
              autoCapitalize="none"
              returnKeyType="search"
            />
            {search.length > 0 && (
              <TouchableOpacity onPress={() => setSearch("")} hitSlop={10} activeOpacity={0.7} accessibilityLabel="Clear search">
                <X size={13} color={colors.textFaint} />
              </TouchableOpacity>
            )}
          </View>

          <ScrollView
            ref={scrollRef}
            onScroll={onScroll}
            scrollEventThrottle={16}
            style={{ flexShrink: 1, minHeight: 0 }}
            showsVerticalScrollIndicator={false}
            bounces={false}
            contentContainerStyle={{ paddingBottom: spacing.xl + contentPaddingBottom }}
            keyboardShouldPersistTaps="always"
            onLayout={e => setGridWidth(e.nativeEvent.layout.width)}
          >
            {results ? (
              results.length === 0 ? (
                <Text style={ms.emptyHint}>No {noun}s match “{q}”.</Text>
              ) : (
                <>
                  <Text style={pt.resultCount}>{plural(results.length).toUpperCase()} FOUND</Text>
                  <View style={pt.grid}>{results.map(r => itemTile(r.item, r.group, true))}</View>
                </>
              )
            ) : active ? (
              <>
                <View style={[pt.banner, { backgroundColor: active.soft }]}>
                  <active.icon size={16} color={active.color} />
                  <Text style={[pt.bannerText, { color: active.color }]}>{active.description}</Text>
                </View>
                <View style={pt.grid}>{active.items.map(i => itemTile(i, active))}</View>
              </>
            ) : (
              <View style={pt.grid}>{groups.map(groupTile)}</View>
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
