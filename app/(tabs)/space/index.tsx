import { NotConnectedOverlay } from "@/src/components/ui/NotConnectedOverlay";
import { useIsWide } from "@/src/components/ui/responsive";
import { accents, Card, colors, Divider, ListRow, PageHeader, Screen, SectionHeader, spacing, StatTile } from "@/src/components/ui/kit";
import { useGrids, usePoints, useStacks, useTools } from "@/src/providers/RobotProvider";
import { router } from "expo-router";
import { Box, Grid3x3, Layers, LayoutGrid, MapPin, MoveHorizontal, Wrench } from "lucide-react-native";
import { StyleSheet, View } from "react-native";

const MENU_ITEMS = [
  {
    label: "Points",
    description: "View, move to, and manage saved robot positions",
    icon: MapPin,
    tileColor: colors.successSoft,
    iconColor: colors.success,
    onPress: () => router.navigate("/space/points"),
  },
  {
    label: "Tools",
    description: "Define TCP offsets and tool frame configurations",
    icon: Wrench,
    tileColor: colors.accentSoft,
    iconColor: colors.accent,
    onPress: () => router.navigate("/space/tools"),
  },
  {
    label: "Locals",
    description: "Configure local coordinate reference frames",
    icon: Grid3x3,
    tileColor: accents.purpleSoft,
    iconColor: accents.purple,
    onPress: () => router.navigate("/space/locals"),
  },
  {
    label: "Grids",
    description: "Define 2D position arrays for pick-and-place and pallet operations",
    icon: LayoutGrid,
    tileColor: colors.warningSoft,
    iconColor: colors.warning,
    onPress: () => router.navigate("/space/grids"),
  },
  {
    label: "Stacks",
    description: "Define 1D position arrays with optional round-robin indexing",
    icon: Layers,
    tileColor: accents.purpleSoft,
    iconColor: accents.purple,
    onPress: () => router.navigate("/space/stacks"),
  },
  {
    label: "Conveyor Tracking",
    description: "Track and pick parts on moving belts",
    icon: MoveHorizontal,
    tileColor: accents.orangeSoft,
    iconColor: accents.orange,
    onPress: () => router.navigate("/space/conveyors"),
  },
  {
    label: "3D View",
    description: "Watch the cell live and arrange its models in the scene editor",
    icon: Box,
    tileColor: accents.cyanSoft,
    iconColor: accents.cyan,
    onPress: () => router.navigate("/space/view-3d"),
  },
];

export default function SpacePage() {
  const points = usePoints();
  const grids  = useGrids();
  const stacks = useStacks();
  const tools  = useTools();
  // Narrow screens wrap the four tiles into a 2×2 grid so each keeps the full padding (matching the
  // I/O and Program tabs) without truncating its label; wide shows them in one even row.
  const isWide = useIsWide();

  const summaryTiles = [
    { label: "Points", value: points.length, icon: MapPin,     tint: [colors.success, colors.successSoft] as [string, string] },
    { label: "Tools",  value: tools.length,  icon: Wrench,     tint: [colors.accent,  colors.accentSoft]  as [string, string] },
    { label: "Grids",  value: grids.length,  icon: LayoutGrid, tint: [colors.warning, colors.warningSoft] as [string, string] },
    { label: "Stacks", value: stacks.length, icon: Layers,     tint: [accents.purple, accents.purpleSoft] as [string, string] },
  ];

  return (
    <View style={styles.container}>
      <NotConnectedOverlay />
      <PageHeader title="Space" subtitle="Points, tools, grids, and workspace setup" />

      <Screen>
        {/* ── Workspace summary ── */}
        <View style={[styles.tileRow, !isWide && styles.tileRowWrap]}>
          {summaryTiles.map(({ label, value, icon, tint }) => (
            <StatTile key={label} label={label} value={value} icon={icon} tint={tint}
              style={[styles.tile, !isWide && styles.tileNarrow]} />
          ))}
        </View>

        {/* ── Navigation ── */}
        <SectionHeader title="Navigate to" />
        <Card>
          {MENU_ITEMS.map((item, i) => {
            const Icon = item.icon;
            const isLast = i === MENU_ITEMS.length - 1;
            return (
              <View key={item.label}>
                <ListRow
                  card={false}
                  title={item.label}
                  subtitle={item.description}
                  icon={<Icon size={20} color={item.iconColor} />}
                  iconColor={item.tileColor}
                  onPress={item.onPress}
                />
                {!isLast && <Divider inset />}
              </View>
            );
          })}
        </Card>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },

  // ── Stat tile rows ────────────────────────────────────────────────────────
  // Single fixed row of 4 equal columns — NO flexWrap. Each tile is flex:1 so
  // the cards always share the row evenly regardless of width or fold state.
  // (flexWrap + percentage/measured flexBasis used to let the 4th tile reflow
  //  to its own full-width line on some widths / after a foldable resize.)
  tileRow: {
    flexDirection: "row",
    gap: spacing.sm + 2,
  },
  tileRowWrap: { flexWrap: "wrap" },
  tileNarrow:  { flexBasis: "47%" },
  tile: {
    flex: 1,
    minWidth: 0,
    // Keep StatTile's own padding so these KPIs match the I/O and Program tabs — the tile is the
    // single reusable component (src/components/ui/kit/StatTile) so the look never drifts; content
    // shrinks/truncates on small phones rather than wrapping.
  },
});
