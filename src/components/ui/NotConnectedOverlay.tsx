import { Button, buttonTextColor, colors } from "@/src/components/ui/kit";
import { setSelectedRobot } from "@/src/connections/robotState";
import type { RobotInfo } from "@/src/models/robotModels";
import { robotImage, robotTypeLabel } from "@/src/models/robotTypes";
import { useConnected, useSelectedRobot } from "@/src/providers/RobotProvider";
import { robotClient } from "@/src/services/RobotConnectService";
import { router } from "expo-router";
import { ArrowLeftRight, RotateCw, WifiOff } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from "react-native";

/** After this long trying, suggest what to check. */
const SLOW_CONNECT_S = 8;

/** Drop the selected robot and go pick another on the Robot tab. */
function changeRobot() {
  robotClient.disconnect();
  setSelectedRobot(null);
  router.navigate("/(tabs)/robot");
}

/**
 * Covers a page that needs a robot. With a robot selected but not (yet) connected it says which
 * robot it is reaching, with its details, a retry and a way to pick a different robot; with none
 * selected it asks the user to connect to one.
 */
export function NotConnectedOverlay() {
  const connected = useConnected();
  const robot = useSelectedRobot();

  if (connected) return null;

  return (
    <View style={styles.overlay} pointerEvents="box-none">
      {robot ? <ConnectingCard key={`${robot.ipAddress}:${robot.port}`} robot={robot} /> : <NoRobotCard />}
    </View>
  );
}

function ConnectingCard({ robot }: { robot: RobotInfo }) {
  // Seconds since this robot started (re)connecting; restarts on retry (and per robot: the card is
  // keyed by address).
  const [since, setSince] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  const slow = seconds >= SLOW_CONNECT_S;

  function retry() {
    setSince(Date.now());
    robotClient.connectTo(robot);
  }

  const typeLabel = robotTypeLabel(robot.robotType);

  return (
    <View style={[styles.card, styles.cardWide]}>
      <Image source={robotImage(robot.robotType)} style={styles.robotImage} resizeMode="contain" />

      <View style={styles.connectingRow}>
        <ActivityIndicator size="small" color={colors.accent} />
        <Text style={styles.title} numberOfLines={1}>Connecting to {robot.robotName || "robot"}</Text>
      </View>

      <View style={styles.details}>
        {!!typeLabel && <Detail label="Type" value={typeLabel} />}
        <Detail label="Address" value={`${robot.ipAddress}:${robot.port}`} mono />
        {!!robot.serialNumber && <Detail label="Serial" value={robot.serialNumber} mono />}
        <Detail label="Trying for" value={`${seconds} s`} />
      </View>

      <Text style={styles.subtitle}>
        {slow
          ? "Taking a while. Check the controller is running and this device is on the same network."
          : "This page opens once the robot answers."}
      </Text>

      <View style={styles.actions}>
        <Button label="Retry now" variant="secondary" size="sm" style={styles.action}
          icon={<RotateCw size={15} color={buttonTextColor("secondary")} />} onPress={retry} />
        <Button label="Change robot" variant="primary" size="sm" style={styles.action}
          icon={<ArrowLeftRight size={15} color={buttonTextColor("primary")} />} onPress={changeRobot} />
      </View>
    </View>
  );
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={[styles.detailValue, mono && styles.mono]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

function NoRobotCard() {
  return (
    <View style={styles.card}>
      <View style={styles.iconWrap}>
        <WifiOff size={36} color={colors.textMuted} />
      </View>

      <Text style={styles.title}>Not Connected</Text>
      <Text style={styles.subtitle}>
        Connect to a robot to use this feature.
      </Text>

      <Pressable style={styles.button} onPress={changeRobot}>
        <Text style={styles.buttonText}>Connect To Robot</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(255,255,255,0.88)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 16,
    zIndex: 100,
  },

  card: {
    width: 260,
    backgroundColor: colors.surface,
    borderRadius: 20,
    paddingVertical: 32,
    paddingHorizontal: 28,
    alignItems: "center",
    gap: 8,
    shadowColor: "#000",
    shadowOpacity: 0.1,
    shadowRadius: 20,
    elevation: 8,
    borderWidth: 1,
    borderColor: colors.background,
  },

  cardWide: {
    width: 340,
    maxWidth: "100%",
    paddingVertical: 24,
    paddingHorizontal: 22,
  },

  robotImage: {
    width: 120,
    height: 120,
    marginBottom: 4,
  },

  connectingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    maxWidth: "100%",
  },

  details: {
    alignSelf: "stretch",
    backgroundColor: colors.background,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginTop: 6,
    gap: 4,
  },

  detailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },

  detailLabel: {
    fontSize: 12,
    color: colors.textMuted,
  },

  detailValue: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.text,
    flexShrink: 1,
    textAlign: "right",
  },

  mono: {
    fontFamily: "monospace",
  },

  actions: {
    flexDirection: "row",
    gap: 8,
    alignSelf: "stretch",
    marginTop: 4,
  },

  action: {
    flex: 1,
  },

  iconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.background,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 4,
  },

  title: {
    fontSize: 18,
    fontWeight: "700",
    color: colors.text,
    flexShrink: 1,
  },

  subtitle: {
    fontSize: 13,
    color: colors.textMuted,
    textAlign: "center",
    lineHeight: 19,
    marginBottom: 8,
  },

  button: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 32,
    marginTop: 4,
  },

  buttonText: {
    color: colors.onAccent,
    fontSize: 15,
    fontWeight: "600",
  },
});
