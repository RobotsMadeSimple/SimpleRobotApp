import { ManualJointHoming, MANUAL_HOMING_INFO } from "@/src/components/ui/jog/ManualJointHoming";
import { NotConnectedOverlay } from "@/src/components/ui/NotConnectedOverlay";
import {
  Button,
  buttonTextColor,
  Card,
  colors,
  Divider,
  InfoTip,
  ListRow,
  radii,
  PageHeader,
  Screen,
  SectionHeader,
  shadows,
  spacing,
  StatusPill,
  type,
} from "@/src/components/ui/kit";
import { useRobotStatus } from "@/src/providers/RobotProvider";
import { robotClient } from "@/src/services/RobotConnectService";
import { router } from "expo-router";
import {
  Activity,
  AlertTriangle,
  Cpu,
  Gamepad2,
  HomeIcon,
  OctagonX,
} from "lucide-react-native";
import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";

// ── Homing state → human-readable label ───────────────────────────────────────
const HOMING_LABELS: Record<string, string> = {
  HomeVertical:              "Moving to vertical limit…",
  WaitVerticalStop1:         "Stopping vertical axis…",
  BackOffVertical:           "Backing off vertical sensor…",
  WaitVerticalBackoff:       "Backing off vertical sensor…",
  HomeVerticalSlow:          "Fine-homing vertical axis…",
  WaitVerticalMoveComplete:  "Stopping vertical axis…",
  SetVerticalHomed:          "Setting vertical zero…",
  HomeHorizontal:            "Moving to horizontal limit…",
  WaitHorizontalStop1:       "Stopping horizontal axis…",
  BackOffHorizontal:         "Backing off horizontal sensor…",
  WaitHorizontalBackoff:     "Backing off horizontal sensor…",
  HomeHorizontalSlow:        "Fine-homing horizontal axis…",
  WaitHorizontalMoveComplete:"Stopping horizontal axis…",
  SetHorizontalHomed:        "Setting horizontal zero…",
  HomeJ1:                    "Moving J1 to limit…",
  WaitJ1Stop1:               "Stopping J1…",
  BackOffJ1:                 "Backing off J1 sensor…",
  WaitJ1Backoff:             "Backing off J1 sensor…",
  HomeJ1Slow:                "Fine-homing J1…",
  WaitJ1MoveComplete:        "Stopping J1…",
  SetJ1MotorHomed:           "Setting J1 zero…",
  HomingComplete:            "Homing complete!",
};

export default function Control() {
  const s = useRobotStatus();
  const isHoming = !!s?.homingState && s.homingState !== "WaitingForStart";
  const homingLabel = s?.homingState ? (HOMING_LABELS[s.homingState] ?? s.homingState) : "";

  type PendingAction = {
    label: string;
    sub: string;
    icon: React.ReactNode;
    run: () => void;
    /** Primary button text (default "Confirm"). */
    confirmLabel?: string;
    /** An alternative action offered beneath the primary one (e.g. manual homing on the Home popup). */
    secondary?: { label: string; run: () => void };
  } | null;
  const [confirm, setConfirm] = useState<PendingAction>(null);
  const [homingOpen, setHomingOpen] = useState(false);

  const actions = [
    {
      label: "Jog & Teach",
      sub: "Manually move the robot axes",
      icon: <Gamepad2 size={20} color={colors.accent} />,
      iconBg: colors.accentSoft,
      onPress: () => router.push("/control/jog"),
    },
    {
      label: "Home Robot",
      sub: "Run the homing sequence",
      icon: <HomeIcon size={20} color={colors.success} />,
      iconBg: colors.successSoft,
      onPress: () => setConfirm({
        label: "Home Robot",
        sub: "The robot will move to its home position. Make sure the workspace is clear.",
        icon: <HomeIcon size={28} color={colors.accent} />,
        confirmLabel: "Home",
        run: () => robotClient.sendCommand("Home"),
        // Secondary route from the same popup: set or zero a joint by hand, no motion.
        secondary: { label: "Manual homing instead", run: () => { setConfirm(null); setHomingOpen(true); } },
      }),
    },
  ];

  const posSection = (
    <>
      <SectionHeader
        title="Status"
        icon={Activity}
        right={
          <InfoTip text="Shows whether the robot is homed, moving, faulted, or has a driver connected. The live position readout lives on the Jog & Teach screen." />
        }
      />
      <Card padded={false}>
        <View style={styles.badgeRow}>
          <StatusPill
            label={s?.wasHomed ? "Homed" : "Not Homed"}
            tone={s?.wasHomed ? "success" : "neutral"}
            dot
          />

          {s?.faulted && (
            <StatusPill
              label="Fault"
              tone="danger"
              icon={<AlertTriangle size={11} color={colors.danger} />}
            />
          )}

          <StatusPill
            label={s?.moving ? "Moving" : "Idle"}
            tone={s?.moving ? "accent" : "neutral"}
            dot
          />

          <StatusPill
            label={s?.driverConnected ? "Driver" : "No Driver"}
            tone={s?.driverConnected ? "success" : "neutral"}
            icon={<Cpu size={11} color={s?.driverConnected ? colors.success : colors.textMuted} />}
          />

          {s?.driverConnected && (
            <StatusPill
              label={s?.driverOk ? "Driver OK" : "Fault"}
              tone={s?.driverOk ? "success" : "danger"}
              dot
            />
          )}
        </View>
      </Card>
    </>
  );

  const actionsSection = (
    <>
      <SectionHeader title="Actions" style={styles.actionsHeader} />
      {/* Encapsulating (padded) card with flat ListRows + dividers — matches the Space tab. */}
      <Card>
        {actions.map((item, i) => (
          <View key={item.label}>
            <ListRow
              card={false}
              title={item.label}
              subtitle={item.sub}
              icon={item.icon}
              iconColor={item.iconBg}
              onPress={item.onPress}
            />
            {i < actions.length - 1 && <Divider inset />}
          </View>
        ))}
      </Card>
    </>
  );

  return (
    <View style={styles.container}>
      <NotConnectedOverlay />
      <PageHeader title="Control" subtitle="Move the robot and run manual actions" />

      <Screen>
        {/* Status KPIs sit as a full-width row at the top (both widths); actions below. */}
        {posSection}
        {actionsSection}
      </Screen>

      {/* ── Confirmation modal ───────────────────────────────────────── */}
      <Modal visible={!!confirm} transparent animationType="fade" onRequestClose={() => setConfirm(null)}>
        <Pressable style={styles.modalOverlay} onPress={() => setConfirm(null)}>
          <Pressable onPress={() => {}}>
            <Card style={styles.confirmCard}>
              <View style={styles.confirmIconWrap}>{confirm?.icon}</View>
              <Text style={styles.confirmTitle}>{confirm?.label}</Text>
              <Text style={styles.confirmSub}>{confirm?.sub}</Text>
              <View style={styles.confirmButtons}>
                <Button
                  label="Cancel"
                  variant="secondary"
                  style={styles.confirmBtnFlex}
                  onPress={() => setConfirm(null)}
                />
                <Button
                  label={confirm?.confirmLabel ?? "Confirm"}
                  variant="primary"
                  style={styles.confirmBtnFlex}
                  onPress={() => { confirm?.run(); setConfirm(null); }}
                />
              </View>
              {/* Secondary route (e.g. manual homing) — a quieter alternative beneath the primary action. */}
              {confirm?.secondary && (
                <Button
                  label={confirm.secondary.label}
                  variant="ghost"
                  style={styles.confirmSecondaryBtn}
                  onPress={() => confirm.secondary!.run()}
                />
              )}
            </Card>
          </Pressable>
        </Pressable>
      </Modal>

      {/* ── Manual joint homing modal ────────────────────────────────── */}
      <Modal visible={homingOpen} transparent animationType="slide" onRequestClose={() => setHomingOpen(false)}>
        <View style={styles.sheetBackdrop}>
          <TouchableOpacity style={styles.sheetDismiss} activeOpacity={1} onPress={() => setHomingOpen(false)} />
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <View style={styles.sheetTitleRow}>
                <Text style={styles.sheetTitle}>Manual Joint Homing</Text>
                <InfoTip text={MANUAL_HOMING_INFO} />
              </View>
              <TouchableOpacity onPress={() => setHomingOpen(false)} style={styles.sheetCloseBtn}>
                <Text style={styles.sheetCloseText}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <ManualJointHoming embedded />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ── Homing modal ─────────────────────────────────────────────── */}
      <Modal visible={isHoming} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <Card style={styles.homingCard}>
            <HomeIcon size={32} color={colors.accent} />
            <Text style={styles.homingTitle}>Homing Robot</Text>
            <Text style={styles.homingState}>{homingLabel}</Text>
            <Button
              label="STOP"
              variant="destructive"
              icon={<OctagonX size={22} color={buttonTextColor("destructive")} />}
              style={styles.stopButton}
              textStyle={styles.stopText}
              onPress={() => robotClient.sendCommand("HardStop")}
            />
          </Card>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },

  // ── Position card ────────────────────────────────────────────────────────
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg - 2,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg - 2,
  },

  // ── Section headings ─────────────────────────────────────────────────────
  actionsHeader: { marginTop: spacing.sm },

  // ── Confirmation modal ───────────────────────────────────────────────────
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: "center",
    alignItems: "center",
  },

  confirmCard: {
    width: 290,
    borderRadius: radii.xl,
    padding: spacing.xl,
    alignItems: "center",
    gap: spacing.sm - 2,
    ...shadows.raised,
  },

  confirmIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.background,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: spacing.xs,
  },

  confirmTitle: {
    ...type.title,
    fontSize: 17,
  },

  confirmSub: {
    fontSize: 13,
    color: colors.textMuted,
    textAlign: "center",
    lineHeight: 19,
    marginBottom: spacing.sm,
  },

  confirmButtons: {
    flexDirection: "row",
    gap: spacing.sm + 2,
    width: "100%",
  },

  confirmBtnFlex: {
    flex: 1,
  },

  confirmSecondaryBtn: {
    width: "100%",
    marginTop: spacing.sm,
  },

  // ── Manual joint homing sheet ────────────────────────────────────────────
  sheetBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: "flex-end" },
  sheetDismiss:  { flex: 1 },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl,
    padding: spacing.xl - 4, paddingBottom: spacing.xxl + 4,
    maxHeight: "85%",
    ...shadows.raised,
  },
  sheetHeader: {
    flexDirection: "row", alignItems: "center",
    justifyContent: "space-between", marginBottom: spacing.lg,
  },
  sheetTitleRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flex: 1 },
  sheetTitle:     type.title,
  sheetCloseBtn:  { padding: spacing.xs },
  sheetCloseText: { fontSize: 18, color: colors.textMuted },

  // ── Homing modal ─────────────────────────────────────────────────────────
  homingCard: {
    width: 260,
    borderRadius: radii.xl,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.xl,
    alignItems: "center",
    gap: spacing.sm,
    ...shadows.raised,
  },

  homingTitle: {
    ...type.title,
    fontSize: 18,
    marginTop: spacing.xs,
  },

  homingState: {
    fontSize: 13,
    color: colors.textMuted,
    textAlign: "center",
    lineHeight: 19,
    marginBottom: spacing.sm,
  },

  stopButton: {
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.xxl,
    marginTop: spacing.xs,
  },

  stopText: {
    fontSize: 18,
    letterSpacing: 2,
  },
});
