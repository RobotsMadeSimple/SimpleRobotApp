import { motionBoardInfo } from "@/src/models/motionBoards";
import {
  NotConnectedOverlay } from "@/src/components/ui/NotConnectedOverlay";
import { PhoneProvider } from "@/src/components/provider/PhoneProvider";
import { DeleteIconButton } from "@/src/components/ui/DeleteIconButton";
import { useConnected,
  useIoDevices,
  useRelayIO,
  useRobotStatusValue,
  useSerialDevices } from "@/src/providers/RobotProvider";
import { robotClient } from "@/src/services/RobotConnectService";
import { AuxDeviceState,
  CameraState,
  DeviceState,
  firmwareLabel,
  hasKnownFirmware } from "@/src/models/robotModels";
import {
  Cable,
  Camera,
  ChevronRight,
  CircuitBoard,
  Cpu,
  Gauge,
  Plus,
  Radio,
  Smartphone,
  Wifi,
  WifiOff,
  X,
  } from "lucide-react-native";
import { useFocusEffect } from "expo-router";
import { usePushOnce } from "@/src/hooks/usePushOnce";
import React,
  { useCallback,
  useEffect,
  useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { appAlert } from "@/src/components/ui/AppAlert";
import { AnimatedPressable } from "@/src/components/ui/AnimatedPressable";
import { withHaptic } from "@/src/components/ui/haptics";
import { CameraCalibrationControls } from "@/src/components/ui/calibration/CameraCalibrationControls";
import { cameraSourceSummary, cameraSourceTag, isPhoneCamera } from "@/src/components/ui/camera/cameraSource";
import { LEGACY_FIRMWARE_TIP } from "@/src/components/ui/io/ioShared";
import { AddSerialDeviceModal } from "@/src/components/ui/io/AddSerialDeviceModal";
import { DEFAULT_PHONE_DEVICE_NAME } from "@/src/components/provider/providerUtil";
import { PaneWidthContext, usePaneLayout } from "@/src/components/ui/responsive";
import StbPage from "./stb";
import RelayPage from "./relay";
import NanoPage from "./nanos";
import AuxPage from "./auxiliary";
import SerialPage from "./serial";
import CamerasPage from "./cameras";

import {
  Button,
  colors,
  Divider,
  EmptyState,
  InfoTip,
  Input,
  ListRow,
  radii,
  PageHeader,
  Screen,
  SectionHeader,
  shadows,
  spacing,
  StatTile,
  StatusPill,
  type,
} from "@/src/components/ui/kit";

// ── IOConfig type ─────────────────────────────────────────────────────────────

type IOConfig = {
  enableStbCard:   boolean;
  enableIoDevices: boolean;
  enableRelayCard: boolean;
  enableAuxAxis:   boolean;
  enableCameras:   boolean;
};

// ── DeviceNavCard ─────────────────────────────────────────────────────────────

function DeviceNavCard({
  icon,
  name,
  subtitle,
  connected,
  onPress,
  onDelete,
  footer,
  tag,
  fw,
  fwKnown,
  selected,
}: {
  icon: React.ReactNode;
  name: string;
  subtitle: string;
  connected: boolean;
  onPress: () => void;
  onDelete?: () => void;
  /** Extra strip under the row (camera calibration). */
  footer?: React.ReactNode;
  /** Small source tag beside the name ("RTSP" / "HTTP" network cameras). */
  tag?: string | null;
  /** Firmware line under the name (e.g. "fw 1.1.0"), for boards that report it. */
  fw?: string | null;
  /** false → the firmware is legacy/unknown and gets the explainer tip. */
  fwKnown?: boolean;
  /** Wide master-detail: this is the open device (persistent highlight). */
  selected?: boolean;
}) {
  // Pointer hover (web / desktop): lift the card and tint its border. Harmless on touch.
  const [hover, setHover] = useState(false);
  // Split (foldable / tablet) master-detail gives the list a narrow column: shrink the image plate
  // so the device name keeps its room.
  const compact = usePaneLayout() === "split";

  // On web a button-role pressable renders a real <button>, and a <button> may not contain another
  // one. So the card is a plain View: the open-the-device pressable covers the image + name, and the
  // card's own buttons (remove, camera Calibrate) sit beside it rather than inside it.
  const open = withHaptic("selection", onPress);
  return (
    <View style={[styles.deviceCard, (hover || selected) && styles.deviceCardActive, selected && styles.deviceCardSelected]}>
      <View style={styles.deviceRow}>
        <AnimatedPressable
          onPress={open}
          onHoverIn={() => setHover(true)}
          onHoverOut={() => setHover(false)}
          style={styles.deviceMain}
          accessibilityRole="button"
          accessibilityLabel={name}
        >
          {/* The real device on a pure-white plate (device icon stands in until photos are added). */}
          <View style={[styles.imagePanel, compact && styles.imagePanelCompact]}>{icon}</View>

          <View style={styles.deviceBody}>
            <View style={styles.nameRow}>
              <Text style={type.title} numberOfLines={1}>{name}</Text>
              {!!tag && <StatusPill label={tag} tone="accent" />}
            </View>
            {!!fw && (
              <View style={styles.fwRow}>
                <Text style={styles.fwText} numberOfLines={1}>{fw}</Text>
                {fwKnown === false && <InfoTip size={12} text={LEGACY_FIRMWARE_TIP} />}
              </View>
            )}
            {!!subtitle && <Text style={[type.subtitle, styles.deviceSub]} numberOfLines={1}>{subtitle}</Text>}
          </View>
        </AnimatedPressable>

        {onDelete && <DeleteIconButton onPress={onDelete} style={styles.deleteBtn} />}
        {/* Plain pressable (no button role) so the chevron still opens the device. */}
        <Pressable
          onPress={open}
          onHoverIn={() => setHover(true)}
          onHoverOut={() => setHover(false)}
          style={styles.chevronHit}
          accessible={false}
        >
          <ChevronRight size={18} color={colors.textFaint} />
        </Pressable>
      </View>

      {footer}

      {/* Online/offline as a status dot in the card's top-right corner. */}
      <View
        pointerEvents="none"
        style={[styles.statusDot, { backgroundColor: connected ? colors.success : colors.danger }]}
        accessibilityLabel={connected ? "Connected" : "Offline"}
      />
    </View>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function IoPage() {
  const ioDevices  = useIoDevices();
  const serialDevices = useSerialDevices();
  const relay  = useRelayIO();
  const driverConnected = useRobotStatusValue(s => s.driverConnected);
  const motionDriver    = useRobotStatusValue(s => s.motionDriver);
  const motionBoard     = useRobotStatusValue(s => s.motionBoard);
  const board = motionBoardInfo(motionDriver, motionBoard);
  // Device cards open their page once, even when double-tapped before it loads.
  const pushOnce = usePushOnce();

  const [ioConfig,    setIoConfig]    = useState<IOConfig | null>(null);
  const [auxDevices,  setAuxDevices]  = useState<AuxDeviceState[]>([]);
  const [cameras,     setCameras]     = useState<CameraState[]>([]);
  const [devices,     setDevices]     = useState<DeviceState[]>([]);
  const [addModal,    setAddModal]    = useState(false);
  const [addSerialOpen, setAddSerialOpen] = useState(false);
  const [enabling,    setEnabling]    = useState<keyof IOConfig | null>(null);
  // Add-Device modal → "Phone" opens a name step (set up the device; a phone links to it later).
  const [phoneNameStep, setPhoneNameStep] = useState(false);
  const [phoneName,     setPhoneName]     = useState(DEFAULT_PHONE_DEVICE_NAME);

  // Wide master-detail: on split (foldables / tablets) and desktop, selecting a device opens its
  // subpage inline in the right column (the device highlighted on the left) instead of navigating.
  // Phones keep per-device navigation. Split gets a narrower list so the detail keeps room.
  const pane = usePaneLayout();
  const twoPane = pane !== "single";
  type DetailSel = { type: "stb" | "nano" | "relay" | "aux" | "serial" | "camera" | "phone"; id?: string };
  const [sel, setSel] = useState<DetailSel | null>(null);
  // The right column's measured width: device pages size their layout to it, not the window.
  const [detailWidth, setDetailWidth] = useState<number | null>(null);
  const isSel = (type: DetailSel["type"], id?: string) => twoPane && sel?.type === type && sel?.id === id;
  // Desktop → select (inline detail); otherwise navigate to the device's own page.
  const openDevice = (type: DetailSel["type"], id: string | undefined, route: Parameters<typeof pushOnce>[0]) => {
    if (twoPane) setSel({ type, id }); else pushOnce(route);
  };

  // Which cards to show comes from the robot config. Load it when the tab gains
  // focus AND whenever the connection comes up: if the controller starts while
  // this tab is already open, the focus-time request has failed and would
  // otherwise leave the page on the offline defaults until the user navigated away.
  const connected = useConnected();
  const loadIoPage = useCallback(() => {
    if (!connected) {
      setIoConfig(cfg => cfg ?? {
        enableStbCard: true, enableIoDevices: false,
        enableRelayCard: false, enableAuxAxis: false, enableCameras: false,
      });
      return;
    }
    robotClient.getRobotConfig()
      .then(cfg => setIoConfig({
        enableStbCard:   cfg.enableStbCard   ?? true,
        enableIoDevices: cfg.enableIoDevices ?? false,
        enableRelayCard: cfg.enableRelayCard ?? false,
        enableAuxAxis:   cfg.enableAuxAxis   ?? false,
        enableCameras:   cfg.enableCameras   ?? false,
      }))
      .catch(() => {});
    robotClient.getCameras().catch(() => {});
    robotClient.getAuxState().catch(() => {});
    // Refresh Nano + relay state so the IO summary cards reflect outputs a
    // running program changed, not the stale state from the last app action.
    robotClient.getIO().catch(() => {});
    // Generic serial devices aren't gated by robot config — fetch their list directly.
    robotClient.getSerialDevices().catch(() => {});
  }, [connected]);

  useFocusEffect(loadIoPage);
  useEffect(() => { loadIoPage(); }, [loadIoPage]);

  useEffect(() => {
    robotClient.getAuxState().catch(() => {});
    const unsub = robotClient.onAuxAxis(devices => setAuxDevices(devices));
    // Aux state isn't in the status poll; refresh so the card reflects the
    // device coming online (and enable state) without a manual reload.
    const poll = setInterval(() => robotClient.getAuxState().catch(() => {}), 2000);
    return () => { unsub(); clearInterval(poll); };
  }, []);

  useEffect(() => {
    const unsub = robotClient.onCameras(cams => setCameras(cams));
    const poll  = setInterval(() => robotClient.getCameras().catch(() => {}), 3000);
    return () => { unsub(); clearInterval(poll); };
  }, []);

  // The phone shows up as ONE "This phone" IO device (camera + sensors), fed by the provider
  // screen. Devices have no live-push topic, so poll GetDevices (no-op on older controllers).
  useEffect(() => {
    robotClient.getDevices().then(setDevices).catch(() => {});
    const poll = setInterval(() => robotClient.getDevices().then(setDevices).catch(() => {}), 3000);
    return () => clearInterval(poll);
  }, []);

  const enableDeviceType = async (field: keyof IOConfig) => {
    if (!ioConfig || enabling) return;
    setEnabling(field);
    try {
      await robotClient.setRobotConfig({ [field]: true });
      setIoConfig(prev => prev ? { ...prev, [field]: true } : prev);
    } finally {
      setEnabling(null);
    }
  };

  const confirmRemove = (label: string, onConfirm: () => void) => {
    appAlert(
      "Remove Device",
      `Remove "${label}" from the IO panel?`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Remove", style: "destructive", onPress: onConfirm },
      ]
    );
  };

  const disableDeviceType = (field: keyof IOConfig) => {
    robotClient.setRobotConfig({ [field]: false }).catch(() => {});
    setIoConfig(prev => prev ? { ...prev, [field]: false } : prev);
  };

  type AddableType = {
    field: keyof IOConfig;
    icon: React.ReactNode;
    iconBg: string;
    name: string;
    subtitle: string;
    onAdd: () => void;
  };

  // Device types the user can add — only shown if not yet enabled
  // (cameras are always offered since you can have multiple instances)
  const allDeviceTypes: AddableType[] = [
    {
      field: "enableIoDevices",
      icon: <Cpu size={20} color="#4f46e5" />,
      iconBg: "#eef2ff",
      name: "Arduino Nano Device",
      subtitle: "Serial-connected microcontroller",
      onAdd: async () => {
        await enableDeviceType("enableIoDevices");
        setAddModal(false);
      },
    },
    {
      field: "enableRelayCard",
      icon: <Radio size={20} color="#0891b2" />,
      iconBg: "#ecfeff",
      name: "USB Relay Board",
      subtitle: "DCTTECH 4CH · HID",
      onAdd: async () => {
        await enableDeviceType("enableRelayCard");
        setAddModal(false);
      },
    },
    {
      field: "enableAuxAxis",
      icon: <Gauge size={20} color="#7c3aed" />,
      iconBg: "#ede9fe",
      name: "Aux Stepper Axis",
      subtitle: "External stepper driver",
      onAdd: async () => {
        await enableDeviceType("enableAuxAxis");
        setAddModal(false);
      },
    },
    {
      field: "enableCameras",
      icon: <Camera size={20} color={colors.accent} />,
      iconBg: colors.accentSoft,
      name: "Camera",
      subtitle: "USB or network (RTSP / HTTP) camera",
      onAdd: () => {
        setAddModal(false);
        if (!ioConfig?.enableCameras) {
          robotClient.setRobotConfig({ enableCameras: true }).catch(() => {});
          setIoConfig(prev => prev ? { ...prev, enableCameras: true } : prev);
        }
        pushOnce({ pathname: "/(tabs)/io/cameras", params: { addNew: "1" } });
      },
    },
  ];

  // Show each type unless it's already enabled (except cameras, which can have multiple instances)
  const addableTypes = allDeviceTypes.filter(
    t => !ioConfig?.[t.field as keyof IOConfig] || t.field === "enableCameras"
  );

  // A phone device is an all-encompassing IO device (camera + sensors). It's set up here (from any
  // phone/tablet/web) as a named entry; a phone then *links* to it from the device card to become
  // its provider. Every DeviceManager device is a phone/client device. Its backing
  // "phone" camera is surfaced through the device, never as a standalone card in the Cameras list.
  const phoneDevices   = devices;
  const visibleCameras = cameras.filter(c => !isPhoneCamera(c));

  // The phone this device is assigned to provide from (stored in the device's providerConfig blob),
  // for display. null = not linked to any phone yet.
  const assignedPhoneName = (dev: DeviceState): string | null => {
    try {
      const p = JSON.parse(dev.providerConfig ?? "");
      return typeof p?.assignedPhoneName === "string" && p.assignedPhoneName ? p.assignedPhoneName : null;
    } catch { return null; }
  };
  // A phone device is "live" when its channels are fresh OR its backing camera is streaming — a
  // camera-only WebRTC stream pushes no channels, so the device's own freshness alone reads as Offline.
  const phoneDeviceLive = (dev: DeviceState): boolean =>
    dev.connected || cameras.some(c => isPhoneCamera(c) && c.name === dev.name && c.connected);

  // Create a named phone device (setup only — no streaming starts until a phone links to it).
  const createPhoneDevice = async (name: string) => {
    const trimmed = name.trim() || DEFAULT_PHONE_DEVICE_NAME;
    await robotClient.addDevice(trimmed).catch(() => {});
    robotClient.getDevices().then(setDevices).catch(() => {});
  };

  const removePhoneDevice = (dev: DeviceState) => {
    robotClient.removeDevice(dev.id).catch(() => {});
    // Also remove the backing phone camera this device owns (named after the device), so nothing is orphaned.
    const cam = cameras.find(c => isPhoneCamera(c) && c.name === dev.name);
    if (cam) robotClient.removeCamera(cam.id).catch(() => {});
    setDevices(prev => prev.filter(d => d.id !== dev.id));
  };

  const closeAddModal = () => {
    setAddModal(false);
    setPhoneNameStep(false);
    setPhoneName(DEFAULT_PHONE_DEVICE_NAME);
  };

  const addPhoneDevice = async () => {
    const name = phoneName;
    closeAddModal();
    await createPhoneDevice(name);
  };

  // An aux-stepper device's spare-pin IO rides the same ioDevices stream, but it is shown
  // inside that device's Aux Stepper screen (not as its own card here), so exclude it from
  // the generic IO-device cards and the count.
  const auxIds = new Set(auxDevices.map(d => d.deviceId));
  const nanoDevices = ioDevices.filter(n => !auxIds.has(n.id));

  // Devices online/offline summary — the motion board is always present; the rest only
  // count once their device type is enabled, mirroring the cards rendered below.
  const connectionFlags = ioConfig ? [
    driverConnected,
    ...(ioConfig.enableIoDevices ? nanoDevices.map(n => n.connected) : []),
    ...(ioConfig.enableRelayCard ? [relay?.connected ?? false] : []),
    ...(ioConfig.enableAuxAxis ? auxDevices.map(d => d.connected) : []),
    ...(ioConfig.enableCameras ? visibleCameras.map(c => c.connected) : []),
    ...serialDevices.map(s => s.connected),
    ...phoneDevices.map(phoneDeviceLive),
  ] : [];
  const totalDevices   = connectionFlags.length;
  const onlineDevices  = connectionFlags.filter(Boolean).length;
  const offlineDevices = totalDevices - onlineDevices;

  // Wide master-detail: the open device's own subpage, rendered inline (headerless) in the right pane.
  const detailPanel =
    !sel ? (
      <View style={styles.detailEmpty}>
        <EmptyState icon={<CircuitBoard size={32} color={colors.textFaint} />} title="Select a device"
          subtitle="Choose a device on the left to view and control it here." />
      </View>
    ) : sel.type === "stb"    ? <StbPage embedded />
      : sel.type === "relay"  ? <RelayPage embedded />
      : sel.type === "nano"   ? <NanoPage embedded deviceId={sel.id} />
      : sel.type === "aux"    ? <AuxPage embedded deviceId={sel.id} />
      : sel.type === "camera" ? <CamerasPage embedded cameraId={sel.id} />
      : sel.type === "phone"  ? <PhoneProvider embedded key={sel.id} deviceId={sel.id} deviceName={devices.find(d => d.id === sel.id)?.name} />
      :                         <SerialPage embedded deviceId={sel.id} />;

  return (
    <View style={styles.container}>
      <NotConnectedOverlay />
      <PageHeader title="I/O" subtitle="Connected devices, pins, and peripherals" />

      <View style={twoPane ? styles.wideRow : styles.flex1}>
      <View style={twoPane ? (pane === "desktop" ? styles.listCol : styles.listColSplit) : styles.flex1}>
      <Screen>
        {ioConfig && (
          // In the master-detail list column the three counts share one row (no icons, tighter padding).
          <View style={[styles.statRow, twoPane && styles.statRowNarrow]}>
            <StatTile label="Devices" value={totalDevices} icon={twoPane ? undefined : CircuitBoard}
                      style={[styles.statTile, twoPane && styles.statTileNarrow]} />
            <StatTile label="Online" value={onlineDevices} icon={twoPane ? undefined : Wifi}
                      tint={[colors.success, colors.successSoft]} style={[styles.statTile, twoPane && styles.statTileNarrow]} />
            <StatTile label="Offline" value={offlineDevices} icon={twoPane ? undefined : WifiOff}
                      tint={[colors.danger, colors.dangerSoft]} style={[styles.statTile, twoPane && styles.statTileNarrow]} />
          </View>
        )}

        <SectionHeader
          title="Devices"
          right={<InfoTip text={`${board.name} is the robot's motion board and its I/O is always available. Add Nano boards, a relay board, aux stepper axes, or cameras for extra I/O — each becomes its own card below.`} />}
        />

        {/* The motion board (STB4100 or the serial step board) — always visible, 1 card */}
        <DeviceNavCard
          icon={<CircuitBoard size={34} color={colors.success} />}
          name={board.name}
          subtitle={board.subtitle}
          connected={driverConnected}
          selected={isSel("stb")}
          onPress={() => openDevice("stb", undefined, "/(tabs)/io/stb")}
        />

        {/* One card per Nano device (aux-stepper spare-pin IO is shown under its Aux card) */}
        {ioConfig?.enableIoDevices && nanoDevices.map((nano, idx) => (
          <DeviceNavCard
            key={nano.id}
            icon={<Cpu size={34} color="#4f46e5" />}
            name={nano.name}
            subtitle={nano.name}
            connected={nano.connected}
            fw={firmwareLabel(nano)}
            fwKnown={hasKnownFirmware(nano)}
            selected={isSel("nano", nano.id)}
            onPress={() => openDevice("nano", nano.id, { pathname: "/(tabs)/io/nanos", params: { deviceId: nano.id } })}
            onDelete={idx === 0 ? () => confirmRemove("Arduino Nano Devices", () => disableDeviceType("enableIoDevices")) : undefined}
          />
        ))}

        {/* Relay board — 1 card */}
        {ioConfig?.enableRelayCard && (
          <DeviceNavCard
            icon={<Radio size={34} color="#0891b2" />}
            name="USB Relay Board"
            subtitle="DCTTECH 4CH · HID"
            connected={relay?.connected ?? false}
            selected={isSel("relay")}
            onPress={() => openDevice("relay", undefined, "/(tabs)/io/relay")}
            onDelete={() => confirmRemove("USB Relay Board", () => disableDeviceType("enableRelayCard"))}
          />
        )}

        {/* One card per aux device */}
        {ioConfig?.enableAuxAxis && auxDevices.map((dev, idx) => (
          <DeviceNavCard
            key={dev.deviceId}
            icon={<Gauge size={34} color="#7c3aed" />}
            name={dev.deviceName}
            subtitle={`${dev.deviceId}${dev.portName ? ` · ${dev.portName}` : ""}`}
            connected={dev.connected}
            fw={firmwareLabel(dev)}
            fwKnown={hasKnownFirmware(dev)}
            selected={isSel("aux", dev.deviceId)}
            onPress={() => openDevice("aux", dev.deviceId, { pathname: "/(tabs)/io/auxiliary", params: { deviceId: dev.deviceId } })}
            onDelete={idx === 0 ? () => confirmRemove("Aux Stepper Axes", () => disableDeviceType("enableAuxAxis")) : undefined}
          />
        ))}

        {/* One card per phone IO device (camera + sensors). Tapping links THIS phone as the
            provider; a device set up on one phone can be linked from another. */}
        {phoneDevices.map(dev => {
          const live = phoneDeviceLive(dev);
          const provider = assignedPhoneName(dev);
          const subtitle = provider
            ? (live ? `Provided by ${provider} · streaming` : `Provided by ${provider}`)
            : "Not linked — open to assign a phone";
          return (
            <DeviceNavCard
              key={dev.id}
              icon={<Smartphone size={34} color={colors.accent} />}
              name={dev.name}
              subtitle={subtitle}
              connected={live}
              selected={isSel("phone", dev.id)}
              onPress={() => openDevice("phone", dev.id, { pathname: "/(tabs)/io/phone-provider", params: { deviceId: dev.id, name: dev.name } })}
              onDelete={() => confirmRemove(dev.name, () => removePhoneDevice(dev))}
            />
          );
        })}

        {/* One card per camera (phone cameras excluded — they live under the phone device) */}
        {ioConfig?.enableCameras && visibleCameras.map(cam => (
          <DeviceNavCard
            key={cam.id}
            icon={<Camera size={34} color={colors.accent} />}
            name={cam.name}
            subtitle={`${cameraSourceSummary(cam)} · ${cam.targetFps}fps`}
            tag={cameraSourceTag(cam)}
            connected={cam.connected}
            selected={isSel("camera", cam.id)}
            onPress={() => openDevice("camera", cam.id, { pathname: "/(tabs)/io/cameras", params: { cameraId: cam.id } })}
            onDelete={() => confirmRemove(cam.name, () => robotClient.removeCamera(cam.id).catch(() => {}))}
            footer={<CameraCalibrationControls camera={cam} layout="footer" />}
          />
        ))}

        {/* One card per generic serial device */}
        {serialDevices.map(dev => (
          <DeviceNavCard
            key={dev.id}
            icon={<Cable size={34} color="#0f766e" />}
            name={dev.name}
            subtitle={`${dev.portName} · ${dev.baudRate} baud`}
            connected={dev.connected}
            selected={isSel("serial", dev.id)}
            onPress={() => openDevice("serial", dev.id, { pathname: "/(tabs)/io/serial", params: { deviceId: dev.id } })}
            onDelete={() => confirmRemove(dev.name, () => robotClient.removeSerialDevice(dev.id).catch(() => {}))}
          />
        ))}

        {/* Add Device button */}
        <Button
          variant="dashed"
          label="Add Device"
          icon={<Plus size={15} color={colors.accent} />}
          onPress={() => setAddModal(true)}
        />
      </Screen>
      </View>
      {twoPane && (
        <View style={styles.detailCol} onLayout={e => setDetailWidth(Math.round(e.nativeEvent.layout.width))}>
          {detailWidth != null && (
            <PaneWidthContext.Provider value={detailWidth}>{detailPanel}</PaneWidthContext.Provider>
          )}
        </View>
      )}
      </View>

      {/* Add Device — centered modal */}
      <Modal
        visible={addModal}
        transparent
        animationType="fade"
        onRequestClose={() => setAddModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOuter}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
        <Pressable style={styles.modalOverlay} onPress={() => setAddModal(false)}>
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{phoneNameStep ? "Set up a phone" : "Add Device"}</Text>
              <TouchableOpacity onPress={closeAddModal} hitSlop={8}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {phoneNameStep ? (
              <>
                <Text style={styles.modalSubtitle}>
                  Name this phone device. Set it up here, then open it on any phone to stream that
                  phone&apos;s camera & sensors — the phone that links can be a different one.
                </Text>
                <Input
                  value={phoneName}
                  onChangeText={setPhoneName}
                  placeholder={DEFAULT_PHONE_DEVICE_NAME}
                  autoFocus
                  returnKeyType="done"
                  onSubmitEditing={addPhoneDevice}
                />
                <View style={styles.modalButtons}>
                  <Button label="Back" variant="secondary" style={styles.modalBtnFlex} onPress={() => setPhoneNameStep(false)} />
                  <Button label="Add" style={styles.modalBtnFlex} onPress={addPhoneDevice} />
                </View>
              </>
            ) : (
              <>
                <Text style={styles.modalSubtitle}>
                  Select a device type to add to this controller.
                </Text>
                {addableTypes.map((devType) => {
                  const busy = enabling === devType.field;
                  return (
                    <View key={devType.field}>
                      <ListRow
                        card={false}
                        title={devType.name}
                        subtitle={devType.subtitle}
                        icon={devType.icon}
                        iconColor={devType.iconBg}
                        onPress={devType.onAdd}
                        chevron={!busy}
                        right={busy ? <ActivityIndicator size="small" color={colors.accent} /> : undefined}
                      />
                      <Divider inset />
                    </View>
                  );
                })}

                {/* A phone IO device (camera + sensors). Multiple are allowed, and the phone that
                    links as provider can be a different one than set it up here. */}
                <ListRow
                  card={false}
                  title="Phone"
                  subtitle="Camera & sensors — streamed from a phone"
                  icon={<Smartphone size={20} color={colors.accent} />}
                  iconColor={colors.accentSoft}
                  onPress={() => { setPhoneName(DEFAULT_PHONE_DEVICE_NAME); setPhoneNameStep(true); }}
                  chevron
                />
                <Divider inset />

                {/* A generic serial device — user picks a port and defines its own commands.
                    Not gated by robot config; multiple are allowed. */}
                <ListRow
                  card={false}
                  title="Generic Serial Device"
                  subtitle="Any device on a serial port — define your own commands"
                  icon={<Cable size={20} color="#0f766e" />}
                  iconColor="#ccfbf1"
                  onPress={() => { closeAddModal(); setAddSerialOpen(true); }}
                  chevron
                />
              </>
            )}
            </ScrollView>
          </Pressable>
        </Pressable>
        </KeyboardAvoidingView>
      </Modal>

      {/* Generic serial device — a dedicated two-step add flow (pick port → name/baud/line ending) */}
      <AddSerialDeviceModal
        key={addSerialOpen ? "serial-add-open" : "serial-add-closed"}
        visible={addSerialOpen}
        onClose={() => setAddSerialOpen(false)}
        onAdded={(id) => pushOnce({ pathname: "/(tabs)/io/serial", params: { deviceId: id } })}
      />
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },

  // Wide master-detail: device list on the left, the open device's subpage inline on the right.
  flex1:     { flex: 1 },
  wideRow:   { flex: 1, flexDirection: "row" },
  // Desktop list column grows with the window (400 → 540) so the cards keep breathing room on big screens.
  listCol:   { width: "32%", minWidth: 400, maxWidth: 540 },
  listColSplit: { width: 340 },
  detailCol: { flex: 1, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
  detailEmpty: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl },

  statRow:  { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  statTile: { flex: 1, minWidth: 130 },
  // Master-detail list column: keep all three counts on one row.
  statTileNarrow: { minWidth: 0, paddingHorizontal: spacing.md },
  statRowNarrow:  { flexWrap: "nowrap", gap: spacing.sm },

  // ── Device card (mirrors the Robot connection cards) ─────────────────────────
  // A taller card with the device on a white image plate, name + firmware + subtitle,
  // a corner status dot, and a hover/press lift.
  deviceCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    // Screen already adds a spacing.md gap between its children; pull the cards back together so the
    // devices sit closer to each other than the default list rhythm.
    marginBottom: -spacing.sm,
    overflow: "hidden",
    ...shadows.soft,
  },
  deviceCardActive: {
    borderColor: colors.accent,
    ...shadows.raised,
  },
  deviceCardSelected: {
    backgroundColor: colors.accentSoft,
  },
  deviceRow: {
    flexDirection: "row",
    alignItems: "stretch",
    paddingRight: spacing.md,
  },
  deviceMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    paddingRight: spacing.sm,
  },
  chevronHit: { justifyContent: "center", paddingLeft: spacing.xs },
  imagePanel: {
    width: 84,
    height: 84,
    borderRadius: radii.md,
    backgroundColor: "#ffffff",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    justifyContent: "center",
    alignItems: "center",
  },
  imagePanelCompact: { width: 60, height: 60 },
  deviceBody: { flex: 1, minWidth: 0, gap: 2 },
  nameRow:    { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" },
  fwRow:      { flexDirection: "row", alignItems: "center", gap: 3 },
  fwText:     { ...type.mono, fontSize: 12, color: colors.textFaint },
  deviceSub:  { marginTop: 1 },
  statusDot: {
    position: "absolute",
    top: spacing.sm,
    right: spacing.sm,
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  deleteBtn: { padding: spacing.xs + 2, marginLeft: 0, alignSelf: "center" },

  // ── Add Device modal ───────────────────────────────────────────────────────
  modalOuter: { flex: 1 },
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.xl,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    width: "100%",
    maxWidth: 400,
    maxHeight: "85%",
    padding: spacing.lg + 4,
    ...shadows.raised,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.xs,
  },
  modalTitle:    type.pageTitle,
  modalSubtitle: { ...type.subtitle, marginBottom: spacing.md, lineHeight: 18 },

  // Phone set-up step (name entry) buttons.
  modalButtons: { flexDirection: "row", gap: spacing.sm + 2, marginTop: spacing.md },
  modalBtnFlex: { flex: 1 },

  allAddedRow: { paddingVertical: spacing.lg, alignItems: "center" },
  allAddedText: { fontSize: 14, color: colors.textFaint },
});
