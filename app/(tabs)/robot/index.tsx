import { AddressList, ReachDot, RobotCard } from "@/src/components/ui/RobotCards";
import {
  Button,
  buttonTextColor,
  Card,
  colors,
  Divider,
  EmptyState,
  IconTile,
  Input,
  InfoTip,
  PageHeader,
  Screen,
  SectionHeader,
  spacing,
  StatTile,
  type,
} from "@/src/components/ui/kit";
import { usePaneLayout } from "@/src/components/ui/responsive";
import { RobotInfo } from "@/src/models/robotModels";
import { useRobots, useSelectedRobot } from "@/src/providers/RobotProvider";
import { isSaved, manualRobot, parseManualAddress, robotKey, sameRobot, removeRecent, toggleSaved, useConnectionStore } from "@/src/services/connectionStore";
import { useAllAvailability, useAvailabilityChecks } from "@/src/services/robotAvailability";
import { connectToRobot } from "@/src/services/robotConnect";
import { ChevronDown, ChevronUp, Clock, QrCode, Radar, Star, Wifi, WifiOff, X } from "lucide-react-native";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import ConnectedRobot from "./connected-robot";

export default function Robot() {
  const selectedRobot = useSelectedRobot();
  // The dashboard is drawn in place at the tab's root route rather than on a screen of its own.
  // Redirecting (a replace) used to push the `index` route then replace it with `connected-robot`, so
  // re-tapping the already-focused Robot tab (which resets to the initial route `index`) stacked a
  // duplicate `connected-robot` entry and made Back appear to re-open About. Keeping it on `index`
  // keeps the initial route stable and never leaves the tab blank on disconnect.
  return selectedRobot ? <ConnectedRobot /> : <ConnectScreen />;
}

function ConnectScreen() {
  const robots = useRobots();
  const { recents, saved } = useConnectionStore();
  const [manualIp, setManualIp] = useState("");
  const [showRecent, setShowRecent] = useState(false);
  // The recent row whose other addresses are expanded (by robot key).
  const [openAddrs, setOpenAddrs] = useState<string | null>(null);

  // Two columns only at desktop (≥1100); below that the NavRail sidebar is
  // already up, so a fixed 360px left column would squeeze the discovered-robots
  // list and truncate its cards — keep it single-column instead.
  const twoCol = usePaneLayout() === "desktop";

  // Check every entry shown anywhere on this screen, once each.
  const listed = [...robots, ...saved, ...recents].filter((r, i, all) => all.findIndex(o => robotKey(o) === robotKey(r)) === i);
  useAvailabilityChecks(listed);
  const availability = useAllAvailability();
  const available = listed.filter(r => availability(r).state === "online");
  const availableCount = available.filter((r, i) => available.findIndex(o => sameRobot(o, r)) === i).length;

  // A remembered robot connects on the best of all its known addresses; `exact` uses just this one.
  // No navigation needed — selecting a robot flips this tab to the connected dashboard in place.
  function connectRobot(robot: RobotInfo, exact = false) {
    connectToRobot(robot, { exact });
  }

  function connectManual() {
    // "host" connects on port 9000; "host:port" (e.g. localhost:9300) on that port.
    const addr = parseManualAddress(manualIp);
    if (!addr) return;
    connectRobot(manualRobot(addr.host, addr.port), true);
  }

  // The robots announcing themselves, plus remembered ones (typed address, station tag, VPN) that
  // answer right now. One entry per robot, the announced one first. A robot that was switched off can
  // stay announced for a long time, so one that answers on none of its addresses is left out; a
  // starred one is then listed under Saved Robots.
  const reachable: RobotInfo[] = [...robots.filter(r => availability(r).state !== "offline"), ...available];
  const uniqueRobots = reachable.filter((r, i) => reachable.findIndex(o => sameRobot(o, r)) === i);

  // Label for a recent/saved entry: a learned robot name, else the raw address.
  const entryTitle = (r: RobotInfo) =>
    r.robotName && r.robotName !== "Manual" ? r.robotName : r.ipAddress;

  const manualSection = (
    <>
      <SectionHeader
        title="Manual Connection"
        right={<InfoTip text="Type the robot's IP address. The app connects on port 9000 unless you add another one, like 192.168.1.50:9300 or localhost:9300." />}
      />
      <Card>
        <View style={styles.inputRow}>
          <IconTile size={36}>
            <Wifi size={18} color={colors.accent} />
          </IconTile>
          <Input
            value={manualIp}
            onChangeText={setManualIp}
            placeholder="192.168.1.50"
            style={styles.input}
            keyboardType="default"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="go"
            onSubmitEditing={connectManual}
          />
          <Button label="Connect" size="sm" onPress={connectManual} disabled={!manualIp.trim()} />
        </View>

        <Button
          label="Scan station tag"
          variant="secondary"
          size="sm"
          icon={<QrCode size={16} color={buttonTextColor("secondary")} />}
          onPress={() => router.navigate("/robot/scan-station")}
          style={styles.scanBtn}
        />

        {recents.length > 0 && (
          <>
            <Divider style={styles.lastIpDivider} />
            {/* Clickable "last connection" row that expands the full recent history. */}
            <TouchableOpacity style={styles.recentHeader} onPress={() => setShowRecent(v => !v)} activeOpacity={0.7}>
              <Clock size={14} color={colors.textFaint} />
              <Text style={styles.recentHeaderText} numberOfLines={1}>
                Recent connections ({recents.length})
              </Text>
              <Text style={styles.recentToggle}>{showRecent ? "Hide" : "Show recent"}</Text>
              {showRecent
                ? <ChevronUp   size={16} color={colors.textFaint} />
                : <ChevronDown size={16} color={colors.textFaint} />}
            </TouchableOpacity>

            {showRecent && (
              <View style={styles.recentList}>
                {recents.map(r => {
                  // One row per robot; its other addresses expand underneath.
                  const key = robotKey(r);
                  const reach = availability(r);
                  const shown = reach.best ?? { host: r.ipAddress, port: r.port };
                  const others = reach.addresses.length - 1;
                  const open = openAddrs === key && others > 0;
                  return (
                    <View key={key}>
                      <View style={styles.recentRow}>
                        <ReachDot state={reach.state} />
                        <TouchableOpacity style={[styles.recentConnect, reach.state === "offline" && styles.dim]} onPress={() => connectRobot(r)} activeOpacity={0.7}>
                          <Text style={styles.recentName} numberOfLines={1}>{entryTitle(r)}</Text>
                          <Text style={styles.recentSub} numberOfLines={1}>
                            {r.robotType ? `${r.robotType} · ` : ""}{shown.host}:{shown.port}
                          </Text>
                        </TouchableOpacity>
                        {others > 0 && (
                          <Pressable
                            onPress={() => setOpenAddrs(open ? null : key)}
                            hitSlop={8}
                            style={styles.moreChip}
                            accessibilityLabel={open ? "Hide other addresses" : "Show other addresses"}
                          >
                            <Text style={styles.moreChipText}>+{others}</Text>
                            {open
                              ? <ChevronUp   size={12} color={colors.textFaint} />
                              : <ChevronDown size={12} color={colors.textFaint} />}
                          </Pressable>
                        )}
                        <Pressable onPress={() => toggleSaved(r)} hitSlop={8} style={styles.recentIcon} accessibilityLabel={isSaved(r) ? "Unsave robot" : "Save robot"}>
                          {/* key flips with saved-state so the SVG remounts — react-native-svg
                              otherwise keeps the old fill on an in-place color-only prop change
                              (lucide builds its paths keyless), leaving the star stale on native. */}
                          <Star key={isSaved(r) ? "on" : "off"} size={16} color={isSaved(r) ? colors.warning : colors.textFaint} fill={isSaved(r) ? colors.warning : "transparent"} />
                        </Pressable>
                        <Pressable onPress={() => removeRecent(r)} hitSlop={8} style={styles.recentIcon} accessibilityLabel="Remove from recent">
                          <X size={16} color={colors.textFaint} />
                        </Pressable>
                      </View>
                      {open && <AddressList robot={r} addresses={reach.addresses} />}
                    </View>
                  );
                })}
              </View>
            )}
          </>
        )}
      </Card>

      <View style={styles.statRow}>
        <StatTile
          label="Available"
          value={availableCount}
          icon={Radar}
          style={styles.statTile}
        />
        <StatTile
          label="Saved"
          value={saved.length}
          icon={Star}
          style={styles.statTile}
        />
      </View>
    </>
  );

  // A saved robot that is announcing itself or answering shows under "Discovered", so only the ones
  // that can't be seen right now are listed here. Matched by serial too, so a robot saved under its
  // Tailscale address is hidden while it is discovered on the LAN.
  const savedOffline = saved.filter(s => !uniqueRobots.some(d => sameRobot(d, s)));

  // Starred (saved) robots sort to the top of the discovered list, then alphabetically. One row per
  // robot even if discovery reports it more than once (on several addresses).
  const robotLabel = (r: RobotInfo) =>
    (r.robotName && r.robotName !== "Manual" ? r.robotName : r.ipAddress) ?? "";
  const sortedRobots = [...uniqueRobots].sort((a, b) => {
    const sa = isSaved(a) ? 0 : 1;
    const sb = isSaved(b) ? 0 : 1;
    if (sa !== sb) return sa - sb;
    return robotLabel(a).localeCompare(robotLabel(b));
  });

  const savedSection = savedOffline.length > 0 ? (
    <>
      <SectionHeader
        title="Saved Robots"
        icon={Star}
        right={<InfoTip text="Starred robots that aren't answering right now. The app keeps checking every address each one was reached on, and moves a robot to Discovered Robots as soon as it answers. Tap a star to remove one." />}
      />
      <View>
        {savedOffline.map(r => <RobotCard key={robotKey(r)} robot={r} />)}
      </View>
    </>
  ) : null;

  const discoveredSection = (
    <>
      <SectionHeader
        title="Discovered Robots"
        icon={Radar}
        right={
          <View style={styles.discoveredHeaderRight}>
            {uniqueRobots.length === 0 && <ActivityIndicator size="small" color={colors.accent} />}
            <InfoTip text="Robots on the same network announce themselves automatically — no setup needed. If yours doesn't show up, it may be on a different network or subnet (mDNS discovery doesn't cross routers or VPNs); connect by IP manually instead. Robots you connected to that way are listed here too whenever they answer. A robot that stops answering is hidden until it answers again, unless it is starred. Each robot shows the address the app will use: the best one that answers, with the local network before a VPN." />
          </View>
        }
      />

      {uniqueRobots.length === 0 ? (
        <EmptyState
          icon={<WifiOff size={32} color={colors.textFaint} />}
          title="Scanning for robots…"
          subtitle="Make sure your robot is powered on and on the same network."
        />
      ) : (
        <View>
          {sortedRobots.map((r) => (
            <RobotCard key={robotKey(r)} robot={r} />
          ))}
        </View>
      )}
    </>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <PageHeader title="Robot" subtitle="Discover and connect to robots on your network" />
      <Screen>
        {twoCol ? (
          <View style={styles.wideRow}>
            <View style={styles.wideLeftCol}>{manualSection}{savedSection}</View>
            <View style={styles.wideRightCol}>{discoveredSection}</View>
          </View>
        ) : (
          <>
            {manualSection}
            {savedSection && <View style={styles.narrowGap}>{savedSection}</View>}
            <View style={styles.narrowGap}>{discoveredSection}</View>
          </>
        )}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  inputRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm + 2 },
  input:    { flex: 1 },

  scanBtn: { marginTop: spacing.sm },

  lastIpDivider: { marginTop: spacing.sm, marginBottom: 2 },
  recentHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: 2,
  },
  recentHeaderText: {
    flex: 1,
    ...type.body,
    color: colors.textSecondary,
    fontWeight: "500",
  },
  recentToggle: {
    ...type.caption,
    color: colors.accent,
    fontWeight: "600",
  },
  recentList: {
    marginTop: 2,
    gap: 2,
  },
  recentRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.xs + 2,
    paddingHorizontal: 2,
  },
  recentConnect: {
    flex: 1,
    minWidth: 0,
  },
  dim: { opacity: 0.4 },
  recentName: {
    ...type.body,
    color: colors.text,
    fontWeight: "500",
  },
  recentSub: {
    ...type.mono,
    fontSize: 12,
    color: colors.textFaint,
    marginTop: 1,
  },
  recentIcon: {
    padding: 2,
  },
  moreChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: colors.surface,
  },
  moreChipText: {
    ...type.caption,
    color: colors.textFaint,
    fontWeight: "600",
  },
  statRow:  { flexDirection: "row", gap: spacing.md },
  statTile: { flex: 1 },

  discoveredHeaderRight: { flexDirection: "row", alignItems: "center", gap: spacing.sm },

  // ── Wide two-column layout ──────────────────────────────────────────────────
  // Manual connect + stats in a fixed left column, discovered robots in the
  // wider right one — mirrors the connected-robot page's split.
  wideRow: {
    flexDirection: "row",
    gap: spacing.lg,
    alignItems: "flex-start",
  },
  wideLeftCol:  { width: 360, gap: spacing.md },
  // gap so the "Discovered Robots" title doesn't get overlapped by the list
  // below it — same fix as the left column already had.
  wideRightCol: { flex: 1, gap: spacing.md },
  // gap here too — narrow mode wraps discoveredSection in this View, so
  // without it "Discovered Robots" overlaps the RobotCard/EmptyState below.
  narrowGap:    { marginTop: spacing.xl, gap: spacing.md },
});
