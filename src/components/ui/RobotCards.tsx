import { Card, colors, radii, spacing, StatusPill, type } from "@/src/components/ui/kit";
import { RobotInfo } from "@/src/models/robotModels";
import { isCgnat } from "@/src/services/addressPick";
import { isSaved, toggleSaved, useConnectionStore } from "@/src/services/connectionStore";
import { connectToRobot } from "@/src/services/robotConnect";
import { type AddressStatus, type Availability, useAvailability } from "@/src/services/robotAvailability";
import { ChevronDown, ChevronUp, Star } from "lucide-react-native";
import React, { useState } from "react";
import { Image, Pressable, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { robotImage, robotTypeLabel } from "@/src/models/robotTypes";

/** What kind of address this is, when that is worth saying. */
function addressKind(host: string): string {
  if (isCgnat(host) || host.endsWith(".ts.net")) return "VPN";
  if (host.startsWith("127.") || host.toLowerCase() === "localhost") return "this device";
  return "";
}

/** Green: answers as this robot. Grey ring: still checking. Grey: no answer. */
export function ReachDot({ state }: { state: Availability["state"] }) {
  return <View style={[styles.dot, state === "online" ? styles.dotOn : state === "checking" ? styles.dotChecking : styles.dotOff]} />;
}

function addressState(a: AddressStatus): Availability["state"] {
  return a.answer === null ? "checking" : a.answer.ok ? "online" : "offline";
}

function addressNote(a: AddressStatus): string {
  if (a.answer === null) return "Checking…";
  if (a.answer.ok) return `${a.answer.ms} ms`;
  return a.answer.other ? `Now ${a.answer.other}` : "No answer";
}

/** A robot's addresses with whether each one answers; tapping one connects on exactly that address. */
export function AddressList({ robot, addresses }: { robot: RobotInfo; addresses: AddressStatus[] }) {
  return (
    <View style={styles.addresses}>
      {addresses.map(a => {
        const state = addressState(a);
        const kind = addressKind(a.host);
        return (
          <TouchableOpacity
            key={`${a.host}:${a.port}`}
            style={styles.addressRow}
            onPress={e => { e.stopPropagation?.(); void connectToRobot({ ...robot, ipAddress: a.host, port: a.port }, { exact: true }); }}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Connect on ${a.host}, port ${a.port}. ${addressNote(a)}`}
          >
            <ReachDot state={state} />
            <Text style={[type.mono, styles.address, state === "online" && styles.addressOn]} numberOfLines={1}>
              {a.host}:{a.port}
            </Text>
            {!!kind && <Text style={styles.note}>{kind}</Text>}
            <Text style={[styles.note, styles.noteEnd]} numberOfLines={1}>{addressNote(a)}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/**
 * One robot on the connection screen. It shows the address a tap will connect on (the best one that
 * answers right now) and is dimmed while none of them does. It can still be tapped then: the robot
 * may have just been switched on.
 */
export function RobotCard({ robot }: { robot: RobotInfo }) {
  useConnectionStore(); // re-render when the saved/star state changes
  // Starred is per robot (matched by serial), so it shows on whichever address the robot is on.
  const saved = isSaved(robot);
  const reach = useAvailability(robot);
  const [open, setOpen] = useState(false);
  const offline = reach.state === "offline";
  const shown = reach.best ?? { host: robot.ipAddress, port: robot.port };
  const kind = addressKind(shown.host);
  const more = reach.addresses.length - 1;

  return (
    <Card onPress={() => { void connectToRobot(robot); }} style={styles.card}>
      <View style={styles.row}>
        <View style={[styles.imageWrapper, offline && styles.dim]}>
          <Image source={robotImage(robot.robotType)} style={styles.image} resizeMode="contain" />
        </View>

        <View style={[styles.info, offline && styles.dim]}>
          <Text style={[type.title, styles.title]} numberOfLines={1}>
            {robot.robotName && robot.robotName !== "Manual" ? robot.robotName : robot.ipAddress}
          </Text>
          {!!robotTypeLabel(robot.robotType) && <Text style={styles.type} numberOfLines={1}>{robotTypeLabel(robot.robotType)}</Text>}
          <Text style={[type.mono, styles.subtext]} numberOfLines={1}>{shown.host}:{shown.port}</Text>
          <View style={styles.statusRow}>
            <ReachDot state={reach.state} />
            <Text style={[styles.status, reach.state === "online" && styles.statusOn]} numberOfLines={1}>
              {reach.state === "online" ? `Available${kind ? ` · ${kind}` : ""}` : offline ? "Not reachable" : "Checking…"}
            </Text>
          </View>
        </View>

        <View style={styles.rightCol}>
          {/* Star — save/unsave this connection (own press, doesn't trigger connect) */}
          <Pressable
            onPress={(e) => { e.stopPropagation?.(); toggleSaved(robot); }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            style={styles.star}
            accessibilityLabel={saved ? "Unsave connection" : "Save connection"}
          >
            {/* key flips with saved-state so the SVG remounts — react-native-svg keeps the old
                fill on an in-place color-only change (lucide paths are keyless) on native. */}
            <Star key={saved ? "on" : "off"} size={18} color={saved ? colors.warning : colors.textFaint} fill={saved ? colors.warning : "transparent"} />
          </Pressable>
          <StatusPill label={offline ? "Try" : "Connect"} tone={offline ? "neutral" : "accent"} style={styles.connectBadge} />
        </View>
      </View>

      {more > 0 && (
        <Pressable
          style={styles.moreRow}
          onPress={e => { e.stopPropagation?.(); setOpen(v => !v); }}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
        >
          <Text style={styles.more}>
            {open ? "Hide addresses" : `${more} other ${more === 1 ? "address" : "addresses"}`}
          </Text>
          {open ? <ChevronUp size={14} color={colors.textMuted} /> : <ChevronDown size={14} color={colors.textMuted} />}
        </Pressable>
      )}
      {open && more > 0 && <AddressList robot={robot} addresses={reach.addresses} />}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: spacing.md },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  dim: { opacity: 0.4 },
  imageWrapper: {
    width: 96,
    height: 96,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    justifyContent: "center",
    alignItems: "center",
  },
  image: {
    width: 96,
    height: 96,
  },
  info: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
    gap: 2,
  },
  title: { fontSize: 16 },
  type: {
    fontSize: 13,
    fontWeight: "500",
    color: colors.accent,
  },
  subtext: { color: colors.textMuted },

  statusRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  status:    { fontSize: 12, fontWeight: "600", color: colors.textMuted },
  statusOn:  { color: colors.success },
  dot:         { width: 8, height: 8, borderRadius: 4 },
  dotOn:       { backgroundColor: colors.success },
  dotOff:      { backgroundColor: colors.borderStrong },
  dotChecking: { borderWidth: 1.5, borderColor: colors.borderStrong },

  rightCol: {
    alignItems: "center",
    gap: spacing.sm,
  },
  star: {
    padding: 2,
  },
  connectBadge: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },

  moreRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4,
    marginTop: spacing.sm, paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
  },
  more: { fontSize: 12, fontWeight: "600", color: colors.textMuted },

  addresses:  { marginTop: spacing.xs },
  addressRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 36 },
  address:    { fontSize: 12, color: colors.textFaint, flexShrink: 1 },
  addressOn:  { color: colors.text },
  note:       { fontSize: 12, color: colors.textMuted },
  noteEnd:    { marginLeft: "auto" },
});
