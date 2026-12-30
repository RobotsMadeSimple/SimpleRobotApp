import { useFocusEffect } from "expo-router";
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Gamepad2, RotateCcw, TriangleAlert, X,
} from "lucide-react-native";
import { Fragment, ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { appAlert } from "@/src/components/ui/AppAlert";
import { AnimatedPressable } from "@/src/components/ui/AnimatedPressable";
import {
  Button, buttonTextColor, Card, colors, Divider, HintBanner, InfoTip, PageHeader, radii, Screen, SectionHeader, spacing, type,
} from "@/src/components/ui/kit";
import { acquireGamepad, gamepadSupported, readGamepad } from "@/src/components/ui/jog/gamepadSource";
import {
  BUTTON_LABEL, describeGamepadAction, gamepadActionGroups, startsMotion, type GamepadTargets,
} from "@/src/components/ui/jog/gamepadTargets";
import { usePaneLayout } from "@/src/components/ui/responsive";
import { GroupedPickerModal } from "@/src/components/ui/vision-editor/GroupedPickerModal";
import type { AuxDeviceState } from "@/src/models/robotModels";
import {
  useBuiltPrograms, useBuiltProgramsLoaded, useConnected, useIoDevices, usePoints, useRelayIO, useRobotStatusValue,
} from "@/src/providers/RobotProvider";
import {
  DEFAULT_GAMEPAD_MAPPING, GAMEPAD_BUTTONS, resetGamepadMapping, setGamepadAction, useGamepadMapping,
  type GamepadButton,
} from "@/src/services/gamepadMapping";
import { robotClient } from "@/src/services/RobotConnectService";

/** What the user picks for every gamepad button. Jogging itself (and running the actions) happens in
 *  JogPad; on this page the gamepad only lights up the row of the button being pressed. */

const SECTIONS: { title: string; buttons: GamepadButton[] }[] = [
  { title: "Face buttons", buttons: ["a", "b", "x", "y"] },
  { title: "Bumpers and triggers", buttons: ["lb", "rb", "lt", "rt"] },
  { title: "D-pad", buttons: ["up", "down", "left", "right"] },
  { title: "Middle buttons and stick presses", buttons: ["back", "start", "l3", "r3"] },
];

const ARROWS = { up: ArrowUp, down: ArrowDown, left: ArrowLeft, right: ArrowRight };
const SHORT: Partial<Record<GamepadButton, string>> = {
  a: "A", b: "B", x: "X", y: "Y", lb: "LB", rb: "RB", lt: "LT", rt: "RT", back: "Back", start: "Start", l3: "L", r3: "R",
};

function ButtonBadge({ button, pressed }: { button: GamepadButton; pressed: boolean }) {
  const Arrow = ARROWS[button as keyof typeof ARROWS];
  const color = pressed ? colors.onAccent : colors.textSecondary;
  const text = SHORT[button] ?? "";
  return (
    <View style={[styles.badge, pressed && styles.badgePressed]}>
      {Arrow ? <Arrow size={18} color={color} />
        : <Text style={[styles.badgeText, text.length > 2 && styles.badgeTextLong, { color }]}>{text}</Text>}
    </View>
  );
}

/** The buttons held right now and whether a gamepad is connected, while this page is in front. */
function useHeldButtons(): { connected: boolean; held: ReadonlySet<GamepadButton> } {
  const [state, setState] = useState<{ connected: boolean; key: string }>({ connected: false, key: "" });
  useFocusEffect(useCallback(() => {
    if (!gamepadSupported) return;
    const release = acquireGamepad();
    const timer = setInterval(() => {
      const pad = readGamepad();
      const key = pad ? GAMEPAD_BUTTONS.filter((_, i) => pad.values[i] > 0.3).join(",") : "";
      setState(prev => (prev.connected === !!pad && prev.key === key ? prev : { connected: !!pad, key }));
    }, 40);
    return () => { clearInterval(timer); release(); setState({ connected: false, key: "" }); };
  }, []));
  const held = useMemo(() => new Set(state.key.split(",").filter(Boolean) as GamepadButton[]), [state.key]);
  return { connected: state.connected, held };
}

function useGamepadTargets(): GamepadTargets {
  const connected = useConnected();
  const programs = useBuiltPrograms();
  const programsLoaded = useBuiltProgramsLoaded();
  const points = usePoints();
  const ioDevices = useIoDevices();
  const relay = useRelayIO();
  const motionDriver = useRobotStatusValue(s => s.motionDriver);
  const motionBoard = useRobotStatusValue(s => s.motionBoard);
  const [aux, setAux] = useState<AuxDeviceState[]>([]);
  const [auxLoaded, setAuxLoaded] = useState(false);
  useEffect(() => robotClient.onAuxAxis(setAux), []);
  // Axes don't ride along with the status, so read them whenever the page opens or reconnects.
  useFocusEffect(useCallback(() => {
    if (!connected) return;
    robotClient.getAuxState().then(() => setAuxLoaded(true), () => {});
  }, [connected]));
  return { connected, programs, programsLoaded, points, ioDevices, relay, motionDriver, motionBoard, aux, auxLoaded };
}

export default function GamepadPage() {
  const saved = useGamepadMapping();
  const mapping = saved ?? DEFAULT_GAMEPAD_MAPPING;
  const targets = useGamepadTargets();
  const pad = useHeldButtons();
  const twoColumns = usePaneLayout() === "desktop";
  const [editing, setEditing] = useState<GamepadButton | null>(null);
  // Built when the picker opens: live values shouldn't reshuffle it while someone is choosing.
  const [picker, setPicker] = useState<ReturnType<typeof gamepadActionGroups>>({ groups: [], actions: new Map() });

  const edit = (button: GamepadButton) => { setPicker(gamepadActionGroups(targets)); setEditing(button); };

  const actions = GAMEPAD_BUTTONS.map(b => mapping[b]);
  const hasStop = actions.some(a => a.type === "stop");
  const canStart = actions.some(startsMotion);
  const isDefault = JSON.stringify(mapping) === JSON.stringify(DEFAULT_GAMEPAD_MAPPING);

  const reset = () => appAlert("Reset all buttons?", "The bumpers rotate again and every other button does nothing.", [
    { text: "Cancel", style: "cancel" },
    { text: "Reset", style: "destructive", onPress: resetGamepadMapping },
  ]);

  const row = (button: GamepadButton) => {
    const action = mapping[button];
    const info = describeGamepadAction(action, targets, button);
    const pressed = pad.held.has(button);
    const empty = action.type === "none";
    return (
      <View style={[styles.row, pressed && styles.rowPressed]}>
        <AnimatedPressable
          style={styles.rowMain}
          onPress={() => edit(button)}
          accessibilityRole="button"
          accessibilityLabel={`${BUTTON_LABEL[button]}: ${info.label}`}
        >
          <ButtonBadge button={button} pressed={pressed} />
          <View style={styles.rowText}>
            <Text style={[type.title, empty && styles.titleEmpty]} numberOfLines={2}>{info.label}</Text>
            <View style={styles.subRow}>
              {info.missing && <TriangleAlert size={12} color={colors.warning} />}
              <Text style={[styles.sub, info.missing && styles.subMissing]} numberOfLines={2}>
                {info.missing ? info.hint : [BUTTON_LABEL[button], info.hint].filter(Boolean).join(" · ")}
              </Text>
            </View>
          </View>
        </AnimatedPressable>
        {!empty && (
          <Pressable
            style={styles.clear}
            onPress={() => setGamepadAction(button, { type: "none" })}
            accessibilityRole="button"
            accessibilityLabel={`Clear ${BUTTON_LABEL[button]}`}
          >
            <X size={18} color={colors.textFaint} />
          </Pressable>
        )}
      </View>
    );
  };

  const section = (title: string, children: ReactNode, tip?: string) => (
    <View key={title} style={[styles.section, twoColumns && styles.sectionHalf]}>
      <SectionHeader title={title} right={tip ? <InfoTip text={tip} /> : undefined} />
      <Card padded={false}>{children}</Card>
    </View>
  );

  return (
    <View style={styles.page}>
      <PageHeader title="Gamepad" backTo="/control/jog"
        crumbs={[{ label: "Control", href: "/control" }, { label: "Jog & Teach", href: "/control/jog" }, { label: "Gamepad" }]}
        subtitle="Choose what each controller button does while jogging" />
      <Screen>
        <Card style={styles.status}>
          <Gamepad2 size={22} color={pad.connected ? colors.accent : colors.textFaint} />
          <View style={styles.rowText}>
            <Text style={type.title}>
              {!gamepadSupported ? "Gamepads don't work on this device" : pad.connected ? "Gamepad connected" : "No gamepad connected"}
            </Text>
            <Text style={styles.sub}>
              {!gamepadSupported ? "Use the app on Android or a computer."
                : pad.connected ? "Press a button to find it below. Nothing moves on this page."
                : "Connect one, then press any button on it. You can set it up without one too."}
            </Text>
          </View>
        </Card>

        {canStart && !hasStop && (
          <HintBanner id="gamepad-no-stop" dismissible={false}>
            A button here starts the robot, but none of them stops it. Set one to Stop, or keep the STOP button on
            the screen within reach.
          </HintBanner>
        )}
        {!targets.connected && (
          <HintBanner id="gamepad-offline" dismissible={false}>
            Connect to the robot to pick its programs, points and axes.
          </HintBanner>
        )}

        <View style={twoColumns ? styles.columns : styles.stack}>
          {SECTIONS.map(s => section(s.title, s.buttons.map((b, i) => (
            <Fragment key={b}>{i > 0 && <Divider />}{row(b)}</Fragment>
          )), s.title === "Bumpers and triggers"
            ? "A trigger set to jog the robot or an axis is proportional: pull further to go faster." : undefined))}
          {section("Sticks", (
            <>
              <View style={styles.row}><View style={styles.fixed}>
                <Text style={type.title}>Left stick</Text><Text style={styles.sub}>Moves X and Y</Text>
              </View></View>
              <Divider />
              <View style={styles.row}><View style={styles.fixed}>
                <Text style={type.title}>Right stick</Text><Text style={styles.sub}>Up and down moves Z</Text>
              </View></View>
            </>
          ), "The sticks always jog the robot. They work in XYZ and Tool mode.")}
        </View>

        <View style={styles.footer}>
          <Text style={styles.note}>
            Buttons work on the jog page in XYZ and Tool mode, and pause while a program runs. Stop and Pause always
            work there. The choices are saved on this device.
          </Text>
          <Button
            label="Reset to default"
            variant="secondary"
            disabled={isDefault}
            icon={<RotateCcw size={16} color={buttonTextColor("secondary")} />}
            onPress={reset}
          />
        </View>
      </Screen>

      <GroupedPickerModal
        visible={editing != null}
        title={editing ? BUTTON_LABEL[editing] : ""}
        searchPlaceholder="Search actions…"
        noun="action"
        groups={picker.groups}
        onPick={key => {
          const action = picker.actions.get(key);
          if (editing && action) setGamepadAction(editing, action);
        }}
        onClose={() => setEditing(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  status: { flexDirection: "row", alignItems: "center", gap: spacing.md },

  stack: { gap: spacing.md },
  columns: { flexDirection: "row", flexWrap: "wrap", gap: spacing.lg },
  section: { gap: spacing.md },
  sectionHalf: { flexGrow: 1, flexBasis: "45%" },

  row: { flexDirection: "row", alignItems: "center", minHeight: 60 },
  rowPressed: { backgroundColor: colors.accentSoft },
  rowMain: {
    flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.md,
    paddingVertical: spacing.sm + 2, paddingHorizontal: spacing.lg - 2,
  },
  rowText: { flex: 1, minWidth: 0 },
  fixed: { flex: 1, paddingVertical: spacing.sm + 2, paddingHorizontal: spacing.lg - 2 },
  titleEmpty: { color: colors.textFaint, fontWeight: "500" },
  subRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs, marginTop: 2 },
  sub: { fontSize: 12.5, color: colors.textMuted, flexShrink: 1 },
  subMissing: { color: colors.warning },
  clear: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },

  badge: {
    width: 42, height: 42, borderRadius: radii.md, alignItems: "center", justifyContent: "center",
    backgroundColor: colors.surfaceHover, borderWidth: 1, borderColor: colors.border,
  },
  badgePressed: { backgroundColor: colors.accent, borderColor: colors.accent },
  badgeText: { fontSize: 15, fontWeight: "700" },
  badgeTextLong: { fontSize: 11 },

  footer: { gap: spacing.md, alignItems: "flex-start", marginTop: spacing.sm },
  note: { fontSize: 13, lineHeight: 19, color: colors.textMuted, maxWidth: 640 },
});
