import { deleteProgram, editProgramHref } from "@/src/services/gcodeProgram";
import { AfterPaint } from "@/src/components/ui/AfterPaint";
import {
  ActionButton } from "@/src/components/ui/ActionButton";
import { VisionResults } from "@/src/components/ui/VisionResults";
import { SpeedOverrideModal } from "@/src/components/ui/SpeedOverrideModal";
import { BuiltProgram,
  PauseReason,
  ProgramStatus,
  ProgramSummary,
  ProgramVariableSnapshot,
  VisionResult, VisionTool, imageDataUri, isListVariable, POINT_AXES, variableList } from "@/src/models/robotModels";
import { useBuiltPrograms,
  useBuiltProgramsLoaded,
  useConnected,
  useGrids,
  usePoints,
  useProgramSummaries,
  useRobotStatus,
  useSelectedRobot,
  useStacks } from "@/src/providers/RobotProvider";
import { describeMoveTarget, movingToPointId, programPointIds } from "@/src/components/ui/cell3d/programPoints";
import { PointActionSheet, usePointPick } from "@/src/components/space/PointActionSheet";
import type { Cell3DTarget } from "@/src/components/ui/cell3d/bridge";
import { useActionPending } from "@/src/hooks/useActionPending";
import { isNotImplementedCommand, isUnsupportedCommand, robotClient } from "@/src/services/RobotConnectService";
import { useBreakpoints } from "@/src/components/ui/builder/useBreakpoints";
import { useStepCatalog } from "@/src/components/ui/builder/useStepCatalog";
import { stepLabel } from "@/src/components/ui/builder/stepUtils";
import { findStep, walkSteps } from "@/src/models/stepTree";
import { findBackgroundStatus } from "@/src/models/backgroundStatus";
import { ProgramStepTrace, type TraceHighlight } from "@/src/components/ui/program/ProgramStepTrace";
import { router,
  Tabs,
  useFocusEffect,
  useLocalSearchParams } from "expo-router";
import { AlertTriangle,
  Box,
  Camera,
  ChevronRight,
  Cpu,
  Edit2,
  Gauge,
  Layers,
  LayoutDashboard,
  PauseCircle,
  Play,
  Square,
  StepForward,
  Trash2,
  XCircle } from "lucide-react-native";
import { useCallback,
  useEffect,
  useMemo,
  useRef,
  useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
// Only for the image variables, which are the one picture here that changes while you
// are looking at it. React Native's own Image blanks and then fades in on every source
// change, which on a board updating each ply reads as a flicker rather than a move.
import { Image as ExpoImage } from "expo-image";
import { ExpandBadge, LiveViewerModal } from "@/src/components/vision/LiveViewerModal";
import { appAlert } from "@/src/components/ui/AppAlert";
import { usePaneLayout, wide } from "@/src/components/ui/responsive";
import { RobotPathMap } from "@/src/components/ui/RobotPathMap";
import { Cell3DView } from "@/src/components/ui/cell3d/Cell3DView";
import { colors, spacing, radii, InfoTip, PageHeader, PositionReadout, SegmentedControl, StatusPill } from "@/src/components/ui/kit";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { isAstroType } from "@/src/models/robotTypes";

// ── Status theming ────────────────────────────────────────────────────────────

type StatusTheme = { bg: string; text: string; bar: string };

// Note: Running/Finishing/Complete's brighter green bar (#22c55e), Complete's own
// bg/text shades (#dcfce7/#15803d), Stopping's orange (#fff7ed/#ea580c/#f97316) and
// Error's bar red (#ef4444) have no matching kit token (kit only defines one shade
// each of success/warning/danger) — left as literals rather than flattening seven
// distinct statuses onto three tones.
const STATUS_THEME: Record<ProgramStatus, StatusTheme> = {
  Ready:     { bg: colors.background,  text: colors.textMuted, bar: colors.textFaint },
  Starting:  { bg: colors.accentSoft,  text: colors.accent,    bar: colors.accentBright },
  Running:   { bg: colors.successSoft, text: colors.success,   bar: "#22c55e" },
  Finishing: { bg: colors.successSoft, text: colors.success,   bar: "#22c55e" },
  Stopping:  { bg: "#fff7ed",          text: "#ea580c",        bar: "#f97316" },
  Stopped:   { bg: colors.background,  text: colors.textMuted, bar: colors.textFaint },
  Complete:  { bg: "#dcfce7",          text: "#15803d",        bar: "#22c55e" },
  Error:     { bg: colors.dangerSoft,  text: colors.danger,    bar: "#ef4444" },
};

// ── Action buttons ────────────────────────────────────────────────────────────

type ActionBtn = { label: string; bg: string; onPress: () => void };

function getButtons(p: ProgramSummary, isBuilt: boolean): ActionBtn[] {
  const { name, status } = p;
  switch (status) {
    case "Ready":
      return [
        { label: "Start",    bg: colors.success, onPress: () => robotClient.startProgram(name) },
      ];
    case "Starting":
    case "Running":
    case "Finishing":
      return [
        { label: "Stop",     bg: colors.danger, onPress: () => robotClient.stopProgram(name) },
      ];
    case "Stopped":
      return [
        { label: "Continue", bg: colors.accent,        onPress: () => robotClient.startProgram(name) },
        { label: "Exit",     bg: colors.textSecondary, onPress: () => robotClient.abortProgram(name) },
      ];
    case "Complete":
      return [
        {
          label: "Run Again",
          bg: colors.success,
          onPress: () => { robotClient.runProgramAgain(name, isBuilt); },
        },
        { label: "Exit",     bg: colors.textSecondary, onPress: () => robotClient.abortProgram(name) },
      ];
    case "Error":
      return [
        { label: "Exit",     bg: colors.danger, onPress: () => robotClient.abortProgram(name) },
      ];
    default:
      return [];
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function syntheticSummary(bp: BuiltProgram): ProgramSummary {
  return {
    name: bp.name,
    description: bp.description,
    status: "Ready",
    currentStepDescription: "",
    currentStepNumber: 0,
    maxStepCount: bp.steps.length,
    errorDescription: "",
    warningDescription: "",
    currentPointName: "",
    start: false,
    stop: false,
    reset: false,
    abort: false,
  };
}

// ── Marquee text (auto-scrolling for long alert messages) ────────────────────

function MarqueeText({ text, style }: { text: string; style?: object }) {
  const anim = useRef(new Animated.Value(0)).current;
  const [textWidth, setTextWidth]           = useState(0);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    anim.stopAnimation();
    if (textWidth <= containerWidth || containerWidth === 0) {
      anim.setValue(0);
      return;
    }
    const distance = textWidth - containerWidth + 24;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(1200),
        Animated.timing(anim, { toValue: -distance, duration: distance * 20, useNativeDriver: true }),
        Animated.delay(400),
        Animated.timing(anim, { toValue: 0, duration: 250, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [textWidth, containerWidth]);

  return (
    <View style={{ flex: 1, overflow: 'hidden' }} onLayout={e => setContainerWidth(e.nativeEvent.layout.width)}>
      <Animated.Text
        style={[style, { transform: [{ translateX: anim }] }]}
        onLayout={e => setTextWidth(e.nativeEvent.layout.width)}
        numberOfLines={1}
      >
        {text}
      </Animated.Text>
    </View>
  );
}

// ── Debugging (controller docs/program-language.md §4.2, §7.3) ───────────────

/** What the pause-reason chip says, and a one-line hint about what Continue / Step do. */
const PAUSE_TEXT: Record<PauseReason, { label: string; hint: string }> = {
  breakpoint: { label: "Paused at breakpoint", hint: "Continue runs on to the next breakpoint. Step runs just the next step." },
  step:       { label: "Paused · stepping",    hint: "Step runs the next step and pauses again. Continue runs on normally." },
  pauseStep:  { label: "Paused by a Pause step", hint: "The program asked to pause here. Continue carries on." },
  user:       { label: "Paused by operator",   hint: "Stopped from the app. Continue carries on from here." },
};

/**
 * The error code behind a program error, when the controller reports one: an `errorCode` field
 * if the status has it, else a leading "code:" / "[code]" that names a known catalog code.
 */
function errorCodeOf(p: ProgramSummary, known: Set<string>): string | null {
  const field = (p as { errorCode?: unknown }).errorCode;
  if (typeof field === "string" && field) return field;
  const m = /^\s*\[?([a-zA-Z][a-zA-Z0-9_]*)\]?\s*:\s/.exec(p.errorDescription ?? "");
  return m && known.has(m[1]) ? m[1] : null;
}

// ── Screen ────────────────────────────────────────────────────────────────────

export default function MonitorProgramScreen() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const programName = name ? decodeURIComponent(name) : "";
  const programSummaries    = useProgramSummaries();
  const builtPrograms       = useBuiltPrograms();
  const builtProgramsLoaded = useBuiltProgramsLoaded();
  const robotStatus         = useRobotStatus();

  const robot   = useSelectedRobot();
  const s       = robot?.status;
  const isAstro = isAstroType(robot?.robotType);
  const allAxes = (isAstro ? ["X", "Y", "Z", "RZ"] : ["X", "Y", "Z", "RX", "RY", "RZ"]) as string[];
  const fmt    = (v?: number) => (v ?? 0).toFixed(1);

  // Position section: the 2D path map or the live 3D view (remembered). A running CNC block's
  // planned toolpath only draws on the 2D map, so 2D is the default for non-ASTRO robots.
  const [posView, setPosView] = useState<"2d" | "3d" | null>(null);
  useEffect(() => {
    AsyncStorage.getItem("monitor.posView").then(v => { if (v === "2d" || v === "3d") setPosView(v); }).catch(() => {});
  }, []);
  const positionView = posView ?? (isAstro ? "3d" : "2d");
  const choosePosView = (v: "2d" | "3d") => { setPosView(v); AsyncStorage.setItem("monitor.posView", v).catch(() => {}); };
  const [pos3dFull, setPos3dFull] = useState(false);

  const builtProgram  = builtPrograms.find((p) => p.name === programName) ?? null;
  const isBuilt       = builtProgram !== null;
  const isBackground  = builtProgram?.isBackground ?? false;
  const bgRunning     = builtProgram ? findBackgroundStatus(robotStatus.backgroundPrograms, builtProgram) : null;

  // Toolpath of the CNC block currently executing — polled from the robot,
  // which resolves the origin anchor and runtime variables when the block
  // starts. Only shown while the block is actually running.
  const [cncToolpath, setCncToolpath] = useState<{ programName: string; paths: number[][]; holes: { x: number; y: number }[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const poll = () => robotClient.getCncToolpath()
      .then(tp => { if (!cancelled) setCncToolpath(tp); })
      .catch(() => {});
    poll();
    const t = setInterval(poll, 1000);
    return () => { cancelled = true; clearInterval(t); };
  }, []);

  const plannedCnc = useMemo(() => {
    if (!cncToolpath || cncToolpath.programName !== programName)
      return { paths: [] as { x: number; y: number }[][], holes: [] as { x: number; y: number }[] };
    const paths: { x: number; y: number }[][] = [];
    for (const flat of cncToolpath.paths ?? []) {
      const pts: { x: number; y: number }[] = [];
      for (let i = 0; i + 1 < flat.length; i += 2) pts.push({ x: flat[i], y: flat[i + 1] });
      if (pts.length >= 2) paths.push(pts);
    }
    return { paths, holes: cncToolpath.holes ?? [] };
  }, [cncToolpath, programName]);

  const liveProgram = programSummaries.find((p) => p.name === programName) ?? null;

  // For background programs, build a richer synthetic summary from the live bg status
  const bgSynth: ProgramSummary | null = isBackground && builtProgram
    ? { ...syntheticSummary(builtProgram), status: bgRunning ? 'Running' : 'Ready', currentStepDescription: bgRunning?.currentStep ?? '' }
    : null;

  const program: ProgramSummary | null =
    liveProgram ?? bgSynth ?? (builtProgram ? syntheticSummary(builtProgram) : null);

  // Guard against double-tap opening two builder screens
  const navigatingToEdit = useRef(false);
  useFocusEffect(useCallback(() => { navigatingToEdit.current = false; }, []));

  function handleEditPress() {
    if (navigatingToEdit.current) return;
    navigatingToEdit.current = true;
    router.push(editProgramHref(programName, builtProgram) as never);
  }

  // Arriving straight from the builder after a first save, the repository can
  // still predate the program we were asked to show. Pull it once rather than
  // sitting on "Program not found" until the next status poll corrects it.
  const [resolving, setResolving] = useState(false);
  useEffect(() => {
    if (program || !programName) return;
    setResolving(true);
    robotClient.getBuiltPrograms()
      .catch(() => {})
      .finally(() => setResolving(false));
  }, [programName, program]);

  const [speedModalOpen, setSpeedModalOpen] = useState(false);
  // Three columns only on genuinely wide (desktop) screens — three side-by-side cards
  // need the room; below that the page stays a single scroll.
  const threeCol = usePaneLayout() === "desktop";

  // Spinner while an action is being applied — see useActionPending for when it
  // clears (status change, a new start, or the background-running flag flipping).
  // A Step press leaves the status at Stopped, so the paused-at step moving is its signal.
  const [pending, setPending] = useActionPending(program, `${!!bgRunning}|${program?.pausedAtStepId ?? ""}`);
  const [deleting, setDeleting] = useState(false);

  // ── Debugging: breakpoints, step mode, live push ───────────────────────────
  const connected   = useConnected();
  const points      = usePoints();
  const grids       = useGrids();
  const stacks      = useStacks();
  // The 3D view draws only the points this program (and the routines it calls) refers to, and
  // highlights the one the robot is moving to.
  const programPoints = useMemo(
    () => programPointIds(builtProgram, builtPrograms, points, grids, stacks),
    [builtProgram, builtPrograms, points, grids, stacks],
  );
  const runningStep = builtProgram && program?.currentStepId ? findStep(builtProgram.steps, program.currentStepId) : undefined;
  const movingToId = movingToPointId(runningStep, s, points);
  const pos3dOptions = useMemo(() => ({ trail: true, points: true, pointIds: programPoints, controls: "views" as const }), [programPoints]);
  // Tapping a point marker opens the shared point action sheet; it offers no moves while a
  // program runs (the sheet checks), so mid-run it only names the point.
  const pick3d = usePointPick();
  const pos3dHighlight = useMemo<Cell3DTarget | null>(
    () => pick3d.highlight ?? (movingToId ? { kind: "point", id: movingToId } : null),
    [pick3d.highlight, movingToId],
  );
  const catalog     = useStepCatalog(connected);
  const breakpoints = useBreakpoints(builtProgram?.id);
  // "no" once the controller has refused a debug command (an older build, or before the
  // debugger landed) — the page then says so instead of failing on every press.
  const [debugSupport, setDebugSupport] = useState<"unknown" | "yes" | "no">("unknown");
  const markDebugError = (e: unknown): boolean => {
    if (isNotImplementedCommand(e) || isUnsupportedCommand(e)) { setDebugSupport("no"); return true; }
    return false;
  };

  // Steps deleted in the editor take their breakpoints with them.
  const stepIdsKey = useMemo(
    () => (builtProgram ? [...walkSteps(builtProgram.steps)].map(x => x.step.id).join(" ") : ""),
    [builtProgram],
  );
  const retainBreakpoints = breakpoints.retain;
  useEffect(() => {
    if (stepIdsKey) retainBreakpoints(stepIdsKey.split(" "));
  }, [stepIdsKey, retainBreakpoints]);

  // While the run is live (running or paused), a breakpoint change applies straight away.
  const runLive = !isBackground && isBuilt && !!program &&
    (program.status === "Running" || program.status === "Starting" || program.status === "Finishing" || program.status === "Stopped");
  const bpKey = breakpoints.list.join(" ");
  useEffect(() => {
    if (!runLive || debugSupport === "no") return;
    robotClient.setBreakpoints(bpKey ? bpKey.split(" ") : [])
      .then(() => setDebugSupport("yes"))
      .catch(e => { markDebugError(e); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bpKey, runLive]);

  // Run (with this device's breakpoints) or start in step mode. A controller without the
  // debugger refuses the options rather than running from the top; offer a plain run instead.
  const runBuilt = (stepMode: boolean, label: string) => {
    setPending(label);
    const bps = breakpoints.list;
    robotClient.executeBuiltProgramDebug(programName, { breakpoints: bps, stepMode })
      .then(() => { if (stepMode || bps.length > 0) setDebugSupport("yes"); })
      .catch(e => {
        setPending(null);
        if (markDebugError(e)) {
          appAlert(
            stepMode ? "Stepping not available" : "Breakpoints not available",
            stepMode
              ? "This controller cannot run a program one step at a time yet."
              : "This controller cannot pause at breakpoints yet. Run the program without them?",
            stepMode
              ? [{ text: "OK" }]
              : [
                  { text: "Cancel", style: "cancel" },
                  { text: "Run", onPress: () => { setPending(label); robotClient.executeBuiltProgram(programName).catch(() => {}); } },
                ],
          );
        } else {
          appAlert("Could not start", e instanceof Error ? e.message : String(e));
        }
      });
  };

  const stepOnce = () => {
    setPending("Step");
    robotClient.stepBuiltProgram()
      .then(() => setDebugSupport("yes"))
      .catch(e => {
        setPending(null);
        if (markDebugError(e)) appAlert("Stepping not available", "This controller cannot run one step at a time yet. Use Continue.");
        else appAlert("Could not step", e instanceof Error ? e.message : String(e));
      });
  };

  // The program's speed factor (SetSpeedFactor), read live while the run is on.
  const [polledFactor, setPolledFactor] = useState<number | null>(null);
  const speedFactor = runLive ? polledFactor : null;
  useEffect(() => {
    if (!runLive) return;
    let cancelled = false;
    const poll = () => robotClient.evaluateExpression("$program.speedFactor", programName)
      .then(r => { if (!cancelled) setPolledFactor(r.ok ? r.value ?? null : null); })
      .catch(() => { if (!cancelled) setPolledFactor(null); });
    poll();
    const t = setInterval(poll, 1000);
    return () => { cancelled = true; clearInterval(t); };
  }, [runLive, programName]);

  // Image — fetched once on mount
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => {
    if (!programName) return;
    robotClient
      .getProgramImages()
      .then((imgs) => setImage(imgs[programName] ?? null))
      .catch(() => {});
  }, [programName]);

  // ── Log polling ────────────────────────────────────────────────────────────
  const [logs, setLogs] = useState<string[]>([]);
  const [totalLogCount, setTotalLogCount] = useState(0);
  const [visibleLogCount, setVisibleLogCount] = useState(50);

  useFocusEffect(
    useCallback(() => {
      if (!programName) return;
      let fetchedUntil = 0;
      let cancelled = false;

      const fetchLogs = async () => {
        if (cancelled) return;
        try {
          const result = await robotClient.getProgramLogs(programName, fetchedUntil);
          if (cancelled) return;
          setTotalLogCount(result.totalCount);
          if (result.logs.length > 0) {
            // Keep only the most recent ~100k in memory so a long run doesn't
            // accumulate millions of entries in the app.
            setLogs((prev) => {
              const next = [...prev, ...result.logs];
              return next.length > 100_000 ? next.slice(next.length - 100_000) : next;
            });
            fetchedUntil = result.totalCount;
          }
        } catch {}
      };

      setLogs([]);
      setTotalLogCount(0);
      setVisibleLogCount(50);
      fetchedUntil = 0;

      fetchLogs();
      const interval = setInterval(fetchLogs, 2000);
      return () => {
        cancelled = true;
        clearInterval(interval);
      };
    }, [programName])
  );


  // ── Vision snapshot polling ────────────────────────────────────────────────
  const [visionSnapshots, setVisionSnapshots] = useState<Record<string, string | null>>({});
  // The vision step whose debug frame is open full screen (it keeps updating there).
  const [fullFrameId, setFullFrameId] = useState<string | null>(null);
  const [visionResults, setVisionResults]     = useState<Record<string, VisionResult | null>>({});
  // Tool lists of the vision programs this program runs, for naming the tools in their results.
  const [visionTools, setVisionTools]         = useState<Record<string, VisionTool[]>>({});

  const visionSteps: { id: string; name: string }[] = [];
  if (builtProgram) {
    const seen = new Set<string>();
    // Walk nested step lists too — a RunVision step can live inside a loop, a branch, a
    // switch case, a try/catch body or a CNC sub-program.
    for (const { step } of walkSteps(builtProgram.steps)) {
      if (step.type === 'RunVision' && step.visionProgramId && !seen.has(step.visionProgramId)) {
        seen.add(step.visionProgramId);
        visionSteps.push({ id: step.visionProgramId, name: step.visionProgramName ?? step.visionProgramId });
      }
    }
  }
  const visionStepsRef = useRef<{ id: string; name: string }[]>(visionSteps);
  visionStepsRef.current = visionSteps;

  useFocusEffect(
    useCallback(() => {
      if (!programName) return;
      let cancelled = false;

      const fetchSnapshots = async () => {
        if (cancelled) return;
        for (const { id } of visionStepsRef.current) {
          // Prefer the live annotated debug frame (inspection overlays drawn) and
          // fall back to the snapshot captured at the end of the last RunVision step.
          const urls = [
            robotClient.visionAnnotatedUrl(id),
            robotClient.programVisionSnapshotUrl(id),
          ].filter((u): u is string => !!u);
          for (const url of urls) {
            try {
              const res = await fetch(url);
              if (res.status !== 200) continue; // 204 = no live frame yet, 404 = none
              const buffer = await res.arrayBuffer();
              if (buffer.byteLength === 0) continue;
              const bytes = new Uint8Array(buffer);
              let binary = '';
              for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
              const dataUri = `data:image/jpeg;base64,${btoa(binary)}`;
              if (!cancelled) setVisionSnapshots(prev => ({ ...prev, [id]: dataUri }));
              break; // newest frame for this program obtained
            } catch {}
          }
          // Structured result values — shown as text alongside the image.
          try {
            const r = await robotClient.getVisionResult(id);
            if (!cancelled) setVisionResults(prev => ({ ...prev, [id]: r }));
          } catch {}
        }
      };

      if (visionStepsRef.current.length > 0) {
        robotClient.getVisionPrograms()
          .then(({ programs }) => { if (!cancelled) setVisionTools(Object.fromEntries(programs.map(p => [p.id, p.tools]))); })
          .catch(() => {});
      }
      fetchSnapshots();
      const interval = setInterval(fetchSnapshots, 1500);
      return () => {
        cancelled = true;
        clearInterval(interval);
      };
    }, [programName])
  );

  // ── Variable snapshots ────────────────────────────────────────────────────
  const [varSnapshots, setVarSnapshots] = useState<ProgramVariableSnapshot[]>([]);
  // Image bytes by variable name, kept out of state until they change — see the poll.
  const [imageData, setImageData] = useState<Record<string, string>>({});
  const imageRevs = useRef<Record<string, number>>({});

  const hasMonitoredVars = (builtProgram?.variables ?? []).some(v => v.displayOnMonitor && (v.isPoint || !isListVariable(v)) && !v.isImage);
  // Names rather than the variables themselves, and memoised on the joined string, so the
  // poll effect does not restart every render on a fresh array identity.
  const monitoredImages = useMemo(
    () => (builtProgram?.variables ?? []).filter(v => v.displayOnMonitor && v.isImage).map(v => v.name),
    [builtProgram?.variables],
  );
  const monitoredImageKey = monitoredImages.join(' ');

  useFocusEffect(
    useCallback(() => {
      if (!programName || (!hasMonitoredVars && !monitoredImageKey)) return;
      let cancelled = false;

      const fetch = () => {
        robotClient.getProgramVariables(programName)
          .then(({ variables, images }) => {
            if (cancelled) return;
            // Only overwrite with a non-empty snapshot. A stopped/finished program reports
            // no values, and we hold the last live ones rather than dropping back to the
            // declared initial values. Cleared on program change (see below).
            if (variables.length > 0) setVarSnapshots(variables);
            for (const img of images) {
              // Revision 0 is "declared, never written" — there is nothing to ask for.
              if (img.revision === 0) continue;
              // Inequality, not increase: a re-run gets a fresh executor whose counter
              // starts again, so the revision can legitimately go backwards and that
              // still means the picture changed.
              if (imageRevs.current[img.name] === img.revision) continue;
              imageRevs.current[img.name] = img.revision;
              robotClient.getProgramVariableImage(programName, img.name)
                .then(data => {
                  if (!cancelled && data) setImageData(prev => ({ ...prev, [img.name]: data }));
                })
                // Forget the revision so the next tick asks again rather than sitting on
                // a picture that never arrived.
                .catch(() => { delete imageRevs.current[img.name]; });
            }
          })
          .catch(() => {});
      };

      fetch();
      const interval = setInterval(fetch, 300);
      return () => { cancelled = true; clearInterval(interval); };
    }, [programName, hasMonitoredVars, monitoredImageKey])
  );

  // A different program's images and values are not this one's. Clearing on the name
  // rather than in the poll's cleanup keeps the last frame/values on screen when the page
  // merely loses focus, while still resetting when you open a different program.
  useEffect(() => {
    imageRevs.current = {};
    setImageData({});
    setVarSnapshots([]);
  }, [programName]);

  // The variable poll re-renders this page every 300ms. Built inline, the data URI would
  // be a new string on each of those renders for a picture that had not changed, and
  // handing an image a new source is how you get it to reload and flicker. imageData only
  // gets a new identity when a revision actually moved, so this holds still between moves.
  const imageUris = useMemo(
    () => Object.fromEntries(
      Object.entries(imageData).map(([name, data]) => [name, imageDataUri(data)]),
    ),
    [imageData],
  );

  // ── Persistent alert banner ────────────────────────────────────────────────
  const [pinnedError,   setPinnedError]   = useState('');
  const [pinnedWarning, setPinnedWarning] = useState('');
  const prevStatusRef = useRef<string | null>(null);

  // Latch error/warning the moment the server reports one
  useEffect(() => {
    if (program?.errorDescription) setPinnedError(program.errorDescription);
  }, [program?.errorDescription]);

  useEffect(() => {
    if (program?.warningDescription) setPinnedWarning(program.warningDescription);
  }, [program?.warningDescription]);

  // Auto-clear when the program is reset/re-started
  useEffect(() => {
    const curr = program?.status ?? null;
    const prev = prevStatusRef.current;
    prevStatusRef.current = curr;
    if (curr === 'Starting' || (curr === 'Ready' && prev !== null && prev !== 'Ready')) {
      setPinnedError('');
      setPinnedWarning('');
    }
  }, [program?.status]);

  // Progress bar — set directly so it always matches the text, no animation lag.
  // Lives above the early returns below so the hook order stays stable whether
  // or not the program has resolved yet.
  const pct =
    program && program.maxStepCount > 0
      ? Math.round((program.currentStepNumber / program.maxStepCount) * 100)
      : 0;
  const progressAnim = useRef(new Animated.Value(pct)).current;
  useEffect(() => {
    progressAnim.setValue(pct);
  }, [pct]);

  // ── Loading / not-found states ─────────────────────────────────────────────

  // Monitor always sits logically under the robot's program list, whichever
  // route pushed it (the tab index, a list row, or the builder's Run action).
  const monitorCrumbs = [
    { label: "Program", href: "/program" },
    { label: "Programs", href: "/(tabs)/program/robot-programs" },
    { label: programName },
  ];

  if (!program && (!builtProgramsLoaded || resolving)) {
    return (
      <View style={styles.root}>
        <Tabs.Screen options={{ tabBarStyle: { display: "none" }, headerShown: false }} />
        <PageHeader
          title={programName}
          subtitle="Loading from the controller…"
          crumbs={monitorCrumbs}
          backTo="/(tabs)/program/robot-programs"
        />
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={styles.centerTitle}>{programName}</Text>
          <Text style={styles.centerSub}>Loading from controller…</Text>
        </View>
      </View>
    );
  }

  if (!program) {
    return (
      <View style={styles.root}>
        <Tabs.Screen options={{ tabBarStyle: { display: "none" }, headerShown: false }} />
        <PageHeader
          title={programName}
          subtitle="Not registered in the controller"
          crumbs={monitorCrumbs}
          backTo="/(tabs)/program/robot-programs"
        />
        <View style={styles.centerState}>
          <Box size={40} color={colors.borderStrong} />
          <Text style={styles.centerTitle}>Program not found</Text>
          <Text style={styles.centerSub}>"{programName}" is not registered in the controller.</Text>
        </View>
      </View>
    );
  }

  // ── Derived state ──────────────────────────────────────────────────────────

  const isRunnable = isBuilt && program.status === "Ready";
  const isActivelyRunning =
    program.status === "Running" ||
    program.status === "Starting" ||
    program.status === "Finishing";

  const builtProgramNames = new Set(builtPrograms.map((p) => p.name));
  const anotherBuiltRunning = programSummaries.some(
    (p) =>
      p.name !== programName &&
      builtProgramNames.has(p.name) &&
      (p.status === "Running" || p.status === "Starting" || p.status === "Finishing")
  );

  // Debugger state. A paused built program shows why, and the step it runs next.
  const paused       = program.status === "Stopped";
  const pauseReason  = paused ? program.pauseReason ?? null : null;
  const pauseText    = pauseReason ? PAUSE_TEXT[pauseReason] ?? null : null;
  const isErrored    = program.status === "Error";
  const traceId      = paused ? (program.pausedAtStepId ?? program.currentStepId ?? null) : (program.currentStepId ?? null);
  const traceHighlight: TraceHighlight | null =
    isErrored ? "error" : paused ? "paused" : isActivelyRunning ? "running" : null;
  const pausedStep   = paused && program.pausedAtStepId && builtProgram ? findStep(builtProgram.steps, program.pausedAtStepId) : undefined;
  const failedStep   = isErrored && program.currentStepId && builtProgram ? findStep(builtProgram.steps, program.currentStepId) : undefined;
  const errorCodes   = catalog.catalog?.errorCodes ?? [];
  const errorCode    = isErrored ? errorCodeOf(program, new Set(errorCodes.map(c => c.code))) : null;
  const errorSpec    = errorCode ? errorCodes.find(c => c.code === errorCode) : undefined;
  const debuggable   = isBuilt && !isBackground;

  const theme = STATUS_THEME[program.status] ?? STATUS_THEME.Ready;
  // A paused built program: Continue / Step / Stop. Run Again keeps this device's breakpoints.
  const buttons: ActionBtn[] = isRunnable ? []
    : debuggable && paused ? [
        { label: "Continue", bg: colors.accent,  onPress: () => robotClient.startProgram(programName) },
        { label: "Step",     bg: colors.textSecondary, onPress: stepOnce },
        { label: "Stop",     bg: colors.danger,  onPress: () => robotClient.abortProgram(programName) },
      ]
    : debuggable && program.status === "Complete" ? [
        { label: "Run Again", bg: colors.success, onPress: () => { robotClient.resetProgram(programName).catch(() => {}); runBuilt(false, "Run Again"); } },
        { label: "Exit",      bg: colors.textSecondary, onPress: () => robotClient.abortProgram(programName) },
      ]
    : getButtons(program, isBuilt);
  const showActions = buttons.length > 0 || isRunnable;

  // Alert banner derived values
  const hasAlert   = !!(pinnedError || pinnedWarning);
  const isError    = !!pinnedError;
  const alertColor = isError ? colors.danger : colors.warning;

  // ── Render ─────────────────────────────────────────────────────────────────

  // Declared monitor scalars with their initial values. Shown before the program starts
  // (the controller reports no running values yet) so the VARIABLES section is always
  // present instead of popping in on first run. Plain (not memoised) so it can sit after
  // the early returns above without disturbing hook order.
  const declaredMonitorVars: ProgramVariableSnapshot[] = (builtProgram?.variables ?? [])
    .filter(v => v.displayOnMonitor && (v.isPoint || !isListVariable(v)) && !v.isImage && !v.isString)
    // A computed variable has no initial value — its formula only runs on the robot — so
    // it shows a placeholder until the controller reports one.
    .flatMap(v => v.isPoint
      ? POINT_AXES.map(a => ({ name: `${v.name}.${a}`, value: variableList(v)!.items[0][a] ?? 0, isBoolean: false }))
          .filter(x => x.value !== 0 || !/\.r[xy]$/.test(x.name))
      : [{ name: v.name, value: v.isComputed ? NaN : (v.value ?? 0), isBoolean: v.isBoolean === true }]);
  // Live values once running; the declared initial values before then.
  const displayVars = varSnapshots.length > 0 ? varSnapshots : declaredMonitorVars;

  // POINT readout. The controller's currentPointName is authoritative and now carries the grid cell /
  // stack slot (name + the live index it resolved) as well as named points. describeMoveTarget is only
  // a fallback for an older controller that still reports blank for grid/stack moves — and then only
  // for a top-level move, since a move inside a routine isn't in this program's step tree.
  const pointText =
    (program.currentPointName && program.currentPointName.trim()) ||
    describeMoveTarget(runningStep, grids, stacks, points) ||
    "";

  // On desktop each data column scrolls on its own inside a viewport-height row, so the
  // page itself never scrolls and the log fits on screen. On narrow, Column is a plain
  // View and everything stacks in the outer ScrollView exactly as before.
  const Column: any = threeCol ? ScrollView : View;
  const columnProps: any = threeCol
    ? { style: styles.wideCol, contentContainerStyle: styles.wideColContent, nestedScrollEnabled: true, showsVerticalScrollIndicator: false }
    : {};
  // In wide (3-col) mode the page itself never scrolls — each column scrolls on its own — so the
  // outer wrapper is a plain View with a real flex:1. That gives a bounded height down the flex
  // chain, so the log column's inner ScrollView actually clips and scrolls. A ScrollView here would
  // measure its content with an unbounded height, leaving the log list unbounded and unscrollable.
  const Outer: any = threeCol ? View : ScrollView;
  const outerProps: any = threeCol
    ? { style: styles.wideScroll }
    : { style: styles.scroll, contentContainerStyle: wide.content, scrollEnabled: true, showsVerticalScrollIndicator: false };

  return (
    <View style={styles.root}>
      <Tabs.Screen options={{ tabBarStyle: { display: "none" }, headerShown: false }} />
      <PageHeader
        title={programName}
        subtitle={
          `${program.status}` +
          (program.maxStepCount > 0 ? ` · step ${program.currentStepNumber}/${program.maxStepCount} (${pct}%)` : "") +
          (isBackground ? " · background program" : isBuilt ? " · built here" : " · controller program")
        }
        crumbs={monitorCrumbs}
        backTo="/(tabs)/program/robot-programs"
        right={
          <StatusPill
            label={program.status}
            tone={
              program.status === "Error" ? "danger"
                : isActivelyRunning ? "success"
                : program.status === "Stopping" || program.status === "Stopped" ? "warning"
                : "neutral"
            }
            dot
          />
        }
      />

      {/* ── Persistent alert banner (fixed, always visible, no animation) ── */}
      {hasAlert && (
        <View style={[styles.alertBanner, { backgroundColor: alertColor }]}>
          {isError
            ? <XCircle size={16} color={colors.onAccent} />
            : <AlertTriangle size={16} color={colors.onAccent} />
          }
          <MarqueeText text={pinnedError || pinnedWarning} style={styles.alertBannerText} />
          <TouchableOpacity
            onPress={() => { setPinnedError(''); setPinnedWarning(''); }}
            style={styles.alertDismiss}
            activeOpacity={0.7}
          >
            {/* No token for a translucent-white icon tint; kept literal. */}
            <XCircle size={20} color="rgba(255,255,255,0.75)" />
          </TouchableOpacity>
        </View>
      )}

      <AfterPaint fallback={<View style={styles.centerState}><ActivityIndicator size="large" color={colors.accent} /></View>}>
      <Outer {...outerProps}>
        {/* On desktop the sections split into three columns: name + actions, position,
            and the log. On narrower screens these wrapper Views are unstyled, so they
            simply stack and the single-column order is exactly as before. */}
        <View style={threeCol && styles.wideColumns}>
          <Column {...columnProps}>

        {/* ── Program card: identity (name, image, chips) + progress + actions ── */}
        <View style={styles.section}>
          {/* Status + built chip */}
          <View style={styles.heroTopRow}>
            <View style={[styles.statusBadge, { borderColor: theme.bar + "55" }]}>
              <View style={[styles.statusDot, { backgroundColor: theme.bar }]} />
              <Text style={[styles.statusBadgeText, { color: theme.text }]}>
                {program.status}
              </Text>
            </View>
            {isBackground ? (
              <StatusPill label="BACKGROUND" tone="success" icon={<Layers size={11} color={colors.success} />} />
            ) : isBuilt ? (
              <StatusPill label="BUILT" tone="accent" icon={<Cpu size={11} color={colors.accent} />} />
            ) : null}
          </View>

          {/* Image + name/description */}
          <View style={styles.heroIdentity}>
            <View style={[styles.imageWrap, { borderColor: theme.bar + "33" }]}>
              {image ? (
                <Image
                  source={{ uri: imageDataUri(image)! }}
                  style={styles.image}
                  resizeMode="cover"
                />
              ) : (
                <View style={[styles.imageFallback, { backgroundColor: theme.bar + "22" }]}>
                  <Box size={28} color={theme.bar} />
                </View>
              )}
            </View>
            <View style={styles.heroInfo}>
              <Text style={styles.heroName}>{program.name}</Text>
              <Text style={styles.heroDesc} numberOfLines={2}>
                {program.description || "No description"}
              </Text>
            </View>
          </View>

          <View style={styles.progressHeader}>
            <View style={styles.progressLabelRow}>
              <Text style={styles.sectionLabel}>PROGRESS</Text>
              <InfoTip text="Start, Stop and Continue act on the robot immediately." />
            </View>
            <Text style={styles.progressMeta}>
              <Text style={[styles.progressMetaBold, { color: theme.text }]}>
                {program.currentStepNumber}
              </Text>
              <Text style={styles.progressMetaMuted}> / {program.maxStepCount} steps</Text>
            </Text>
          </View>

          <View style={styles.progressTrack}>
            <Animated.View
              style={[
                styles.progressFill,
                {
                  width: progressAnim.interpolate({
                    inputRange:  [0, 100],
                    outputRange: ["0%", "100%"],
                    extrapolate: "clamp",
                  }),
                  backgroundColor: theme.bar,
                },
              ]}
            />
          </View>
          <Text style={[styles.progressPct, { color: theme.text }]}>{pct}%</Text>

          <View style={[styles.stepDescRow, { borderLeftColor: theme.bar }]}>
            <Text style={styles.stepDescLabel}>CURRENT STEP</Text>
            <Text style={[styles.stepDescText, !program.currentStepDescription && styles.stepDescPlaceholder]}>
              {program.currentStepDescription || "—"}
            </Text>
          </View>

          {/* ── Why it is paused, and the step Continue / Step run next ── */}
          {pauseText && (
            <View style={styles.pauseBox}>
              <View style={styles.pauseChipRow}>
                <View style={styles.pauseChip}>
                  <PauseCircle size={13} color={colors.warning} />
                  <Text style={styles.pauseChipText}>{pauseText.label}</Text>
                </View>
              </View>
              {pausedStep && (
                <Text style={styles.pauseStep} numberOfLines={2}>
                  <Text style={styles.pauseStepLabel}>NEXT  </Text>{stepLabel(pausedStep, points)}
                </Text>
              )}
              <Text style={styles.pauseHint}>{pauseText.hint}</Text>
            </View>
          )}

          {/* ── Error details: message, code (catchable or not) and the failing step ── */}
          {isErrored && !!(program.errorDescription || failedStep) && (
            <View style={styles.errorBox}>
              <View style={styles.errorHead}>
                <XCircle size={14} color={colors.danger} />
                <Text style={styles.errorTitle}>{errorSpec?.label ?? "Program error"}</Text>
                {!!errorCode && (
                  <View style={styles.errorCodeChip}>
                    <Text style={styles.errorCodeText}>{errorCode}</Text>
                  </View>
                )}
              </View>
              {!!program.errorDescription && <Text style={styles.errorMsg}>{program.errorDescription}</Text>}
              {failedStep && (
                <Text style={styles.errorMeta} numberOfLines={2}>
                  <Text style={styles.pauseStepLabel}>AT  </Text>{stepLabel(failedStep, points)}
                </Text>
              )}
              {!!errorCode && (
                <Text style={styles.errorMeta}>
                  {!errorSpec
                    ? "A code of the program's own (Raise Error). A Try block that catches it can recover."
                    : errorSpec.catchable
                    ? "A Try block around this step can catch this error and retry or recover."
                    : "This error always ends the program; a Try block cannot catch it."}
                </Text>
              )}
              {!!errorCode && (
                <TouchableOpacity onPress={() => router.navigate({ pathname: "/robot/alarms", params: { code: errorCode } })}
                  accessibilityRole="link" hitSlop={8}>
                  <Text style={styles.errorHelpLink}>What causes this and how to fix it →</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* ── Action buttons ── */}
          {isBackground ? (
            <View style={styles.inlineActions}>
              {bgRunning ? (
                <ActionButton
                  label="Stop"
                  icon={<Square size={14} color={colors.onAccent} fill={colors.onAccent} />}
                  loading={pending === "Stop"}
                  style={[styles.actionBtn, { backgroundColor: colors.danger }]}
                  textStyle={styles.actionBtnText}
                  onPress={() => { setPending("Stop"); robotClient.stopBackgroundProgram(programName, builtProgram?.id).catch(() => {}); }}
                />
              ) : (
                <ActionButton
                  label="Start"
                  icon={<Play size={15} color={colors.onAccent} />}
                  loading={pending === "Start"}
                  style={[styles.actionBtn, { backgroundColor: colors.success }]}
                  textStyle={styles.actionBtnText}
                  onPress={() => { setPending("Start"); robotClient.startBackgroundProgram(programName, builtProgram?.id).catch(() => {}); }}
                />
              )}
            </View>
          ) : showActions ? (
            <View style={styles.inlineActions}>
              {isRunnable ? (
                <>
                  <ActionButton
                    label={anotherBuiltRunning ? "Another Program Running" : "Run Program"}
                    icon={<Play size={15} color={colors.onAccent} />}
                    loading={pending === "Run Program"}
                    disabled={anotherBuiltRunning}
                    style={[styles.actionBtn, { flex: 2, backgroundColor: anotherBuiltRunning ? colors.textFaint : colors.success }]}
                    textStyle={styles.actionBtnText}
                    onPress={() => runBuilt(false, "Run Program")}
                  />
                  {!anotherBuiltRunning && (
                    <ActionButton
                      label="Step"
                      icon={<StepForward size={15} color={colors.onAccent} />}
                      loading={pending === "Step Through"}
                      disabled={pending !== null}
                      style={[styles.actionBtn, { backgroundColor: colors.textSecondary }]}
                      textStyle={styles.actionBtnText}
                      onPress={() => runBuilt(true, "Step Through")}
                    />
                  )}
                </>
              ) : (
                buttons.map((btn) => {
                  const isStartAction = isBuilt && (btn.label === "Continue" || btn.label === "Run Again" || btn.label === "Step");
                  const blocked = isStartAction && anotherBuiltRunning;
                  return (
                    <ActionButton
                      key={btn.label}
                      label={blocked ? "Another Program Running" : btn.label}
                      loading={pending === btn.label}
                      disabled={blocked || (pending !== null && pending !== btn.label)}
                      style={[styles.actionBtn, { backgroundColor: blocked ? colors.textFaint : btn.bg }]}
                      textStyle={styles.actionBtnText}
                      onPress={() => { setPending(btn.label); btn.onPress(); }}
                    />
                  );
                })
              )}
            </View>
          ) : null}

          {/* Edit / Delete now sit inside the progress card, under the run controls. */}
          {isBuilt && (
            <View style={[styles.managementRow, { marginTop: 10 }]}>
              <ActionButton
                label={(builtProgram?.displayPageHtml || (builtProgram?.displayPageLayout?.widgets?.length ?? 0) > 0) ? "Display" : "Display Page"}
                icon={<LayoutDashboard size={15} color={colors.accent} />}
                style={styles.editBtn}
                textStyle={styles.editBtnText}
                spinnerColor={colors.accent}
                onPress={() => router.push(`/program/display-page?name=${encodeURIComponent(programName)}`)}
              />
              <ActionButton
                label="Edit"
                icon={<Edit2 size={15} color={colors.accent} />}
                style={styles.editBtn}
                textStyle={styles.editBtnText}
                spinnerColor={colors.accent}
                onPress={handleEditPress}
              />
              <ActionButton
                label="Delete"
                icon={<Trash2 size={15} color={isActivelyRunning ? "#fca5a5" : colors.danger} />}
                loading={deleting}
                disabled={isActivelyRunning}
                style={[styles.deleteBtn, isActivelyRunning && styles.deleteBtnDisabled]}
                textStyle={[styles.deleteBtnText, isActivelyRunning && styles.deleteBtnTextDisabled]}
                spinnerColor={colors.danger}
                onPress={() =>
                  appAlert(
                    "Delete Program",
                    `Delete "${programName}"? This cannot be undone.`,
                    [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Delete",
                        style: "destructive",
                        onPress: async () => {
                          setDeleting(true);
                          await deleteProgram(programName, builtPrograms).catch(() => {});
                          robotClient.getBuiltPrograms().catch(() => {});
                          router.back();
                        },
                      },
                    ]
                  )
                }
              />
            </View>
          )}
        </View>

        {/* ── Steps: run highlight + breakpoints ── */}
        {builtProgram && (
          <>
            <View style={styles.gapBand} />
            <View style={styles.section}>
              <ProgramStepTrace
                steps={builtProgram.steps}
                points={points}
                highlightId={traceId}
                highlight={traceHighlight}
                description={program.currentStepDescription}
                breakpoints={debuggable ? breakpoints : null}
              />
              {debuggable && debugSupport === "no" && (
                <Text style={styles.debugNote}>
                  This controller does not support breakpoints or stepping yet — the program runs straight through.
                </Text>
              )}
            </View>
          </>
        )}

        {/* ── Variables ── */}
        {displayVars.length > 0 && (
          <>
            <View style={styles.gapBand} />
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>VARIABLES</Text>
              <View style={styles.varGrid}>
                {displayVars.map(v => {
                  // A computed variable whose formula fails reports NaN, which JSON may
                  // carry as null or a string — coerce, and show it rather than crash.
                  const num   = typeof v.value === "number" ? v.value : Number(v.value ?? NaN);
                  const valid = Number.isFinite(num);
                  const display = !valid
                    ? (varSnapshots.length > 0 ? "NaN" : "—")
                    : v.isBoolean
                    ? (num !== 0 ? "True" : "False")
                    : Number.isInteger(num) ? String(num) : num.toFixed(4).replace(/\.?0+$/, '');
                  return (
                    <View key={v.name} style={styles.varCell}>
                      <Text style={styles.varCellName} numberOfLines={1}>${v.name}</Text>
                      <Text style={[styles.varCellValue, valid && v.isBoolean && { color: num !== 0 ? colors.success : colors.danger }]}
                        numberOfLines={1}>{display}</Text>
                    </View>
                  );
                })}
              </View>
            </View>
          </>
        )}

        {/* ── Image variables ── */}
        {monitoredImages.length > 0 && (
          <>
            <View style={styles.gapBand} />
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>IMAGES</Text>
              {monitoredImages.map(name => {
                // The mime was read off the bytes when this was built: CaptureImage
                // writes JPEG, an HTTP inbound mapping writes whatever the server sent.
                const uri = imageUris[name];
                return (
                  <View key={name} style={styles.imgCell}>
                    <Text style={styles.varCellName} numberOfLines={1}>${name}</Text>
                    {uri ? (
                      <ExpoImage
                        source={{ uri }}
                        style={styles.varImage}
                        contentFit="contain"
                        // No crossfade. expo-image holds the frame it already has until
                        // the next one has decoded, so at 0 the board simply changes --
                        // no blank, no fade. Anything above 0 animates a board that is
                        // meant to be read, not watched.
                        transition={0}
                        // Every frame is a one-off: the picture arrives as bytes we
                        // already hold and is superseded on the next move. Caching them
                        // would just accumulate a copy of every ply of the game.
                        cachePolicy="none"
                      />
                    ) : (
                      // Declared but nothing written yet. The placeholder holds the same
                      // space the picture will take, so the page does not jump when the
                      // first frame lands.
                      <View style={styles.varImageEmpty}>
                        <Text style={styles.varImageEmptyText}>No image yet</Text>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          </>
        )}

          </Column>
          <Column {...columnProps}>

        {/* ── Position (foreground only) — speed override merged onto its foot ── */}
        {!isBackground && (
          <>
            <View style={styles.gapBand} />
            <View style={styles.section}>
              <View style={styles.posHeaderRow}>
                <Text style={styles.sectionLabel}>POSITION</Text>
                <SegmentedControl
                  size="sm"
                  style={styles.posViewToggle}
                  options={[{ label: "2D map", value: "2d" }, { label: "3D view", value: "3d" }]}
                  value={positionView}
                  onChange={(v) => choosePosView(v as "2d" | "3d")}
                />
              </View>

              {s && positionView === "3d" && (
                <View style={{ marginBottom: 10 }}>
                  <View style={styles.pos3dWrap}>
                    <Cell3DView style={styles.pos3d} persistKey="monitor" options={pos3dOptions} highlight={pos3dHighlight} onPick={pick3d.onPick} />
                    <View style={styles.pos3dExpand}><ExpandBadge onPress={() => setPos3dFull(true)} /></View>
                  </View>
                </View>
              )}

              {s && positionView === "2d" && (
                <View style={{ marginBottom: 10 }}>
                  <RobotPathMap
                    x={s.x ?? 0}
                    y={s.y ?? 0}
                    targetX={s.targetX}
                    targetY={s.targetY}
                    moving={s.moving}
                    plannedPaths={plannedCnc.paths}
                    plannedHoles={plannedCnc.holes}
                  />
                </View>
              )}

              {/* One DRO with the live position and, beside each axis, the commanded target. */}
              <PositionReadout
                card={false}
                axes={[
                  { label: "X",  value: fmt(s?.x),  target: fmt(s?.targetX),  unit: "mm" },
                  { label: "Y",  value: fmt(s?.y),  target: fmt(s?.targetY),  unit: "mm" },
                  { label: "Z",  value: fmt(s?.z),  target: fmt(s?.targetZ),  unit: "mm" },
                  { label: "RZ", value: fmt(s?.rz), target: fmt(s?.targetRz), unit: "°"  },
                ]}
              />

              <View style={styles.posSubRow}>
                <Text style={styles.posSubLabel}>POINT</Text>
                <Text style={[styles.posSubValue, !pointText && styles.posSubPlaceholder]}>
                  {pointText || "—"}
                </Text>
              </View>

              <View style={styles.posSubRow}>
                <Text style={styles.posSubLabel}>SPEED</Text>
                <Text style={styles.posSubValue}>{fmt(s?.speedS)} mm/s</Text>
                <Text style={styles.posSubDot}>·</Text>
                <Text style={styles.posSubLabel}>ACCEL</Text>
                <Text style={styles.posSubValue}>{fmt(s?.accelS)} mm/s²</Text>
                <Text style={styles.posSubDot}>·</Text>
                <Text style={styles.posSubLabel}>DECEL</Text>
                <Text style={styles.posSubValue}>{fmt(s?.decelS)} mm/s²</Text>
              </View>

              <View style={styles.posSubRow}>
                <Text style={styles.posSubLabel}>OFFSET</Text>
                {allAxes.map((lbl) => {
                  const v = program[`currentOffset${lbl}` as keyof typeof program] as number | undefined;
                  return (
                    <Text key={lbl} style={[styles.posSubValue, v == null && styles.posSubPlaceholder]}>
                      {lbl} {v != null ? (v >= 0 ? "+" : "") + v.toFixed(2) : "—"}{"  "}
                    </Text>
                  );
                })}
              </View>

              <View style={styles.posSubRow}>
                <Text style={styles.posSubLabel}>TOOL</Text>
                {allAxes.map((lbl) => {
                  const v = program[`currentToolOffset${lbl}` as keyof typeof program] as number | undefined;
                  return (
                    <Text key={lbl} style={[styles.posSubValue, v == null && styles.posSubPlaceholder]}>
                      {lbl} {v != null ? (v >= 0 ? "+" : "") + v.toFixed(2) : "—"}{"  "}
                    </Text>
                  );
                })}
              </View>

              {/* Speed override, merged onto the foot of the position card. */}
              <TouchableOpacity style={styles.speedOverrideRow} onPress={() => setSpeedModalOpen(true)} activeOpacity={0.7}>
                {(() => {
                  const pct   = s?.speedOverridePercent ?? 100;
                  const color = pct > 100 ? colors.danger : pct < 50 ? colors.warning : colors.accent;
                  return (
                    <>
                      <Gauge size={16} color={color} />
                      <Text style={{ fontSize: 13, fontWeight: "600", color: colors.textSecondary, flex: 1 }}>Speed Override</Text>
                      <Text style={{ fontSize: 16, fontWeight: "700", color }}>{Math.round(pct)}%</Text>
                      <ChevronRight size={16} color={colors.borderStrong} />
                    </>
                  );
                })()}
              </TouchableOpacity>
              {/* The program's own factor (Set Speed Factor) scales the operator override. */}
              {speedFactor != null && (
                <View style={styles.speedFactorRow}>
                  <Text style={styles.posSubLabel}>PROGRAM FACTOR</Text>
                  <Text style={styles.posSubValue}>{Math.round(speedFactor)}%</Text>
                  <Text style={styles.posSubDot}>·</Text>
                  <Text style={styles.posSubLabel}>MOVES RUN AT</Text>
                  <Text style={[styles.posSubValue, { color: colors.text }]}>
                    {Math.round((s?.speedOverridePercent ?? 100) * speedFactor / 100)}%
                  </Text>
                  <InfoTip text="A Set Speed Factor step scales this program's moves on top of the speed override. It resets to 100% when the program ends." />
                </View>
              )}
            </View>
          </>
        )}

        {/* ── Background Programs (not shown when viewing a background program) ── */}
        {!isBackground && (robotStatus.backgroundPrograms ?? []).length > 0 && (
          <>
            <View style={styles.gapBand} />
            <View style={styles.section}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: spacing.sm }}>
                <Layers size={12} color={colors.success} />
                <Text style={[styles.sectionLabel, { color: colors.success }]}>BACKGROUND PROGRAMS</Text>
              </View>
              {(robotStatus.backgroundPrograms ?? []).map(bg => (
                <View key={bg.name} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: "#22c55e" }} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: "600", color: colors.text }}>{bg.name}</Text>
                    {!!bg.currentStep && (
                      <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 1 }} numberOfLines={1}>{bg.currentStep}</Text>
                    )}
                  </View>
                </View>
              ))}
            </View>
          </>
        )}

        {/* ── Vision Snapshots ── */}
        {visionSteps.length > 0 && (
          <>
            <View style={styles.gapBand} />
            <View style={styles.section}>
              <View style={styles.snapshotHeader}>
                <Camera size={12} color={colors.textFaint} />
                <Text style={styles.sectionLabel}>VISION DEBUG FRAMES</Text>
              </View>
              {visionSteps.map(({ id, name }) => {
                const dataUri = visionSnapshots[id];
                return (
                  <View key={id} style={styles.snapshotItem}>
                    <Text style={styles.snapshotName}>{name}</Text>
                    {dataUri ? (
                      // Also a live frame, replaced on every poll, so the same no-fade
                      // treatment as the image variables above.
                      <TouchableOpacity activeOpacity={0.9} onPress={() => setFullFrameId(id)} accessibilityLabel="View full screen">
                        <ExpoImage
                          source={{ uri: dataUri }}
                          style={styles.snapshotImage}
                          contentFit="contain"
                          transition={0}
                          cachePolicy="none"
                        />
                        <ExpandBadge onPress={() => setFullFrameId(id)} />
                      </TouchableOpacity>
                    ) : (
                      <View style={styles.snapshotPlaceholder}>
                        <Camera size={24} color={colors.borderStrong} />
                        <Text style={styles.snapshotPlaceholderText}>
                          {isActivelyRunning ? 'Waiting for vision frame…' : 'No debug frame yet'}
                        </Text>
                      </View>
                    )}
                    <VisionResults result={visionResults[id] ?? null} tools={visionTools[id]} />
                  </View>
                );
              })}
              <LiveViewerModal
                visible={!!fullFrameId}
                onClose={() => setFullFrameId(null)}
                feedUrl={fullFrameId ? visionSnapshots[fullFrameId] ?? null : null}
                title={visionSteps.find(v => v.id === fullFrameId)?.name}
              />
            </View>
          </>
        )}

          </Column>
          <View style={threeCol && styles.wideCol}>

        {/* ── Logs ── */}
        <View style={styles.gapBand} />
        <View style={[styles.logsSection, threeCol && styles.logsSectionFull]}>
          <View style={styles.logHeader}>
            <Text style={styles.logSectionLabel}>PROGRAM LOG</Text>
            <View style={styles.logHeaderRight}>
              <View style={styles.logCountBadge}>
                <Text style={styles.logCountText}>{totalLogCount} entries</Text>
              </View>
              <InfoTip text="Newest entry first, so the log never scrolls away from you while the program runs. Only the latest 50 are rendered — use Load 50 more to reach older ones." />
            </View>
          </View>
          <ScrollView
            style={threeCol ? styles.logsScrollFull : styles.logsScroll}
            showsVerticalScrollIndicator
            nestedScrollEnabled
          >
            {logs.length === 0 ? (
              <Text style={styles.logsEmpty}>No log entries yet.</Text>
            ) : (
              <>
                {[...logs].reverse().slice(0, visibleLogCount).map((entry, i) => {
                  const entryNumber = logs.length - i;
                  return (
                    <View key={entryNumber} style={[styles.logEntry, i % 2 === 0 && styles.logEntryAlt]}>
                      <Text style={styles.logIndex}>{String(entryNumber).padStart(4, " ")}</Text>
                      <Text style={styles.logText}>{entry}</Text>
                    </View>
                  );
                })}
                {visibleLogCount < logs.length && (
                  <TouchableOpacity
                    style={styles.loadMoreBtn}
                    onPress={() => setVisibleLogCount(c => c + 50)}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.loadMoreText}>
                      Load 50 more  ({logs.length - visibleLogCount} remaining)
                    </Text>
                  </TouchableOpacity>
                )}
              </>
            )}
          </ScrollView>
        </View>

          </View>
        </View>
        {!threeCol && <View style={{ height: 48 }} />}
      </Outer>
      </AfterPaint>

      <SpeedOverrideModal
        visible={speedModalOpen}
        overridePercent={s?.speedOverridePercent ?? 100}
        onClose={() => setSpeedModalOpen(false)}
      />
      <PointActionSheet point={pick3d.point} onClose={pick3d.close} />
      {pos3dFull && (
        <Modal visible animationType="fade" onRequestClose={() => setPos3dFull(false)} supportedOrientations={["portrait", "landscape", "landscape-left", "landscape-right"]}>
          <View style={styles.pos3dFull}>
            <Cell3DView style={{ flex: 1 }} persistKey="monitor" options={pos3dOptions} highlight={pos3dHighlight} onPick={pick3d.onPick} />
            <TouchableOpacity style={styles.pos3dClose} onPress={() => setPos3dFull(false)} accessibilityLabel="Close full screen" hitSlop={10} activeOpacity={0.8}>
              <XCircle size={30} color={colors.onAccent} />
            </TouchableOpacity>
          </View>
        </Modal>
      )}
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: colors.background },

  // ── Wide (desktop) three-column layout ──────────────────────────────────────
  // flexGrow makes the content fill the viewport height (the outer ScrollView has
  // scrolling disabled at this width), and the row + columns inherit that height so
  // each column scrolls on its own instead of the whole page scrolling.
  wideScroll:  { flex: 1, paddingHorizontal: 10, paddingTop: 10 },
  // stretch (not flex-start) so every column takes the row's full height — that is what
  // lets the log card in the right column fill the space instead of sitting in a short box.
  wideColumns: {
    flex: 1,
    flexDirection: "row",
    alignItems: "stretch",
    gap: 10,
    width: "100%",
  },
  wideCol: { flex: 1 },
  // Scroll content for the left/middle data columns (ScrollViews on desktop).
  wideColContent: { paddingBottom: spacing.lg },

  // Speed override, merged onto the foot of the position card with a divider above it.
  speedOverrideRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  scroll: { flex: 1 },

  // ── Center states (loading / not-found) ───────────────────────────────────
  centerState: {
    flex: 1, alignItems: "center", justifyContent: "center",
    gap: spacing.md, padding: spacing.xxl,
  },
  centerTitle: { fontSize: 17, fontWeight: "700", color: colors.text, textAlign: "center" },
  centerSub:   { fontSize: 13, color: colors.textFaint, textAlign: "center", lineHeight: 20 },

  // ── Hero ───────────────────────────────────────────────────────────────────
  heroTopRow: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
  },
  statusBadge: {
    flexDirection: "row", alignItems: "center",
    gap: 7, borderWidth: 1, borderRadius: radii.xl,
    paddingHorizontal: spacing.md, paddingVertical: 5,
  },
  statusDot:       { width: 7, height: 7, borderRadius: 4 },
  statusBadgeText: { fontSize: 13, fontWeight: "700", letterSpacing: 0.2 },

  heroIdentity: { flexDirection: "row", gap: spacing.lg, alignItems: "center" },
  imageWrap: {
    width: 72, height: 72, borderRadius: radii.lg,
    overflow: "hidden", borderWidth: 1.5,
  },
  image:        { width: 72, height: 72 },
  imageFallback: {
    width: 72, height: 72,
    justifyContent: "center", alignItems: "center",
  },
  heroInfo:  { flex: 1, gap: spacing.xs },
  heroName:  { fontSize: 20, fontWeight: "700", color: colors.text, lineHeight: 26 },
  heroDesc:  { fontSize: 13, color: colors.textMuted, lineHeight: 18 },

  // ── Persistent alert banner ────────────────────────────────────────────────
  alertBanner: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 14, paddingVertical: spacing.md,
    gap: 10,
  },
  alertBannerText: {
    flex: 1, fontSize: 13, fontWeight: "700", color: colors.onAccent,
    lineHeight: 18,
  },
  alertDismiss: {
    paddingLeft: spacing.xs, flexShrink: 0,
  },

  // ── Generic section (white bg) ─────────────────────────────────────────────
  section: {
    backgroundColor: colors.surface,
    paddingHorizontal: 20, paddingVertical: 18,
    gap: spacing.md,
  },
  sectionLabel: {
    fontSize: 10, fontWeight: "700", color: colors.textFaint,
    letterSpacing: 1, textTransform: "uppercase",
  },
  posHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  posViewToggle: { width: 180 },
  pos3d: { height: 300, borderRadius: radii.md },
  // Explicit height so the wrapper is a solid containing block for the expand badge (the viewer is
  // an iframe/WebView whose height isn't counted synchronously, which otherwise collapses the wrapper
  // and drops the badge up onto the 2D/3D toggle in the header above).
  pos3dWrap: { position: "relative", height: 300 },
  // The expand button sits in the viewer's own top-right corner.
  pos3dExpand: { position: "absolute", top: 48, right: 10, zIndex: 2 },
  pos3dFull: { flex: 1, backgroundColor: colors.background },
  pos3dClose: { position: "absolute", top: 48, right: 16, backgroundColor: colors.accent, borderRadius: 999, padding: 6 },

  // ── Gap band (gray strip between major sections) ───────────────────────────
  gapBand: { height: 10, backgroundColor: colors.background },

  // ── Progress ───────────────────────────────────────────────────────────────
  progressHeader: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
  },
  progressLabelRow: {
    flexDirection: "row", alignItems: "center", gap: spacing.xs,
  },
  progressMeta:     { fontSize: 13, color: colors.textFaint },
  progressMetaBold: { fontWeight: "700" },
  progressMetaMuted:{},
  progressTrack: {
    height: 10, backgroundColor: colors.border, borderRadius: 5, overflow: "hidden",
  },
  progressFill:  { height: 10, borderRadius: 5 },
  progressPct:   { fontSize: 13, fontWeight: "700", textAlign: "right" },

  stepDescRow: {
    borderLeftWidth: 3, borderRadius: 2,
    paddingLeft: 10, paddingVertical: 6,
    backgroundColor: colors.surfaceMuted, gap: 3,
  },
  stepDescLabel: {
    fontSize: 9, fontWeight: "700", color: colors.textFaint,
    letterSpacing: 0.8, textTransform: "uppercase",
  },
  // Between colors.text and colors.textSecondary with no exact token; left literal.
  stepDescText:        { fontSize: 14, color: "#1f2937", lineHeight: 20 },
  stepDescPlaceholder: { color: colors.borderStrong },

  // ── Debugging: pause reason, error details ────────────────────────────────
  pauseBox: {
    borderRadius: 10, padding: spacing.md, gap: 6,
    backgroundColor: colors.warningSoft, borderWidth: 1, borderColor: "#fde68a",
  },
  pauseChipRow: { flexDirection: "row" },
  pauseChip: {
    flexDirection: "row", alignItems: "center", gap: 6,
    backgroundColor: colors.surface, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4,
  },
  pauseChipText: { fontSize: 12, fontWeight: "700", color: colors.warning },
  pauseStep: { fontSize: 13, color: colors.text, fontWeight: "600" },
  pauseStepLabel: { fontSize: 10, fontWeight: "800", color: colors.textFaint, letterSpacing: 0.6 },
  pauseHint: { fontSize: 12, color: colors.textMuted, lineHeight: 17 },
  errorBox: {
    borderRadius: 10, padding: spacing.md, gap: 6,
    backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: "#fecaca",
  },
  errorHead: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  errorTitle: { fontSize: 13, fontWeight: "800", color: colors.danger },
  errorCodeChip: { backgroundColor: colors.surface, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  errorCodeText: { fontSize: 11, fontWeight: "700", color: colors.danger, fontFamily: "monospace" },
  errorMsg: { fontSize: 13, color: colors.text, lineHeight: 19 },
  errorMeta: { fontSize: 12, color: colors.textMuted, lineHeight: 17 },
  errorHelpLink: { fontSize: 12, fontWeight: "600", color: colors.accent, marginTop: 2 },
  debugNote: { fontSize: 12, color: colors.textMuted, lineHeight: 17 },
  speedFactorRow: {
    flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.xs, paddingTop: spacing.sm,
  },

  // ── Inline actions (inside progress section) ──────────────────────────────
  inlineActions: {
    flexDirection: "row", gap: 10,
  },
  actionBtn: {
    flex: 1, flexDirection: "row", paddingVertical: 13,
    borderRadius: 11, alignItems: "center", justifyContent: "center", gap: 6,
  },
  actionBtnText: { color: colors.onAccent, fontSize: 14, fontWeight: "700" },

  // ── Variables ─────────────────────────────────────────────────────────────
  varGrid: {
    flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: 6,
  },
  varCell: {
    minWidth: 120, flex: 1,
    backgroundColor: colors.surfaceMuted, borderRadius: 10,
    borderWidth: 1, borderColor: colors.border,
    paddingHorizontal: spacing.md, paddingVertical: 10,
    gap: 3,
  },
  varCellName:  { fontSize: 11, fontWeight: "600", color: colors.textMuted },
  varCellValue: { fontSize: 18, fontWeight: "700", color: colors.text },

  imgCell: { marginTop: spacing.sm, gap: spacing.xs },
  // Square, because the thing most likely to end up here is a camera frame or a board
  // and neither wants cropping. contentFit="contain" does the rest.
  varImage: {
    width: "100%", aspectRatio: 1, borderRadius: 10,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceMuted,
  },
  varImageEmpty: {
    width: "100%", aspectRatio: 1, borderRadius: 10,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceMuted,
    alignItems: "center", justifyContent: "center",
  },
  varImageEmptyText: { fontSize: 12, color: colors.textFaint },

  // ── Management (edit / delete) ─────────────────────────────────────────────
  managementRow: { flexDirection: "row", gap: 10 },
  editBtn: {
    flex: 1, flexDirection: "row", paddingVertical: spacing.md,
    borderRadius: 10, alignItems: "center", justifyContent: "center", gap: 6,
    borderWidth: 1.5, borderColor: colors.accentFaded, backgroundColor: colors.accentSoft,
  },
  editBtnText: { color: colors.accent, fontSize: 14, fontWeight: "700" },
  deleteBtn: {
    flex: 1, flexDirection: "row", paddingVertical: spacing.md,
    borderRadius: 10, alignItems: "center", justifyContent: "center", gap: 6,
    // No token for this lighter danger border shade (danger/dangerSoft are the only
    // danger tokens); left literal.
    borderWidth: 1.5, borderColor: "#fca5a5", backgroundColor: colors.dangerSoft,
  },
  deleteBtnDisabled: { opacity: 0.5 },
  deleteBtnText:         { color: colors.danger, fontSize: 14, fontWeight: "700" },
  deleteBtnTextDisabled: { color: "#fca5a5" },

  // ── Position ───────────────────────────────────────────────────────────────
  posSubRow: {
    flexDirection: "row", alignItems: "center", flexWrap: "wrap",
    gap: spacing.xs, paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
  },
  posSubLabel: {
    fontSize: 10, fontWeight: "700", color: colors.textFaint, letterSpacing: 0.5,
  },
  posSubValue: {
    fontSize: 12, fontWeight: "600", color: colors.textSecondary,
  },
  posSubPlaceholder: { color: colors.borderStrong },
  posSubDot: { fontSize: 10, color: colors.borderStrong },

  // ── Vision Snapshots ───────────────────────────────────────────────────────
  snapshotHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  snapshotItem: { gap: spacing.sm },
  snapshotName: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  snapshotImage: { width: '100%', height: 200, borderRadius: 8, backgroundColor: '#000' },
  snapshotPlaceholder: {
    height: 120, borderRadius: 8,
    backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
  },
  snapshotPlaceholderText: { fontSize: 12, color: colors.textFaint },

  // ── Logs ───────────────────────────────────────────────────────────────────
  // Deliberate dark terminal look for the log console — distinct from the rest of the
  // page and outside the light-surface token palette, so these slate shades and the
  // translucent-white overlays below are left as literals rather than forced onto
  // colors.* tokens meant for the light UI.
  logsSection: {
    backgroundColor: "#0f172a",
    paddingHorizontal: 16, paddingTop: 14, paddingBottom: 16,
    gap: 10,
  },
  logHeader: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
  },
  logHeaderRight: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  logSectionLabel: {
    fontSize: 10, fontWeight: "700", color: "#475569",
    letterSpacing: 1, textTransform: "uppercase",
  },
  logCountBadge: {
    backgroundColor: "rgba(255,255,255,0.08)", borderRadius: 10,
    paddingHorizontal: spacing.sm, paddingVertical: 2,
  },
  logCountText: { fontSize: 11, fontWeight: "600", color: "#64748b" },
  logsScroll: {
    height: 260, borderRadius: 8,
  },
  // Desktop three-column: the log card and its scroll fill the column height (which the
  // stretched row gives them) instead of the fixed 260 box used in the single column.
  logsSectionFull: { flex: 1 },
  logsScrollFull:  { flex: 1, borderRadius: 8 },
  logsEmpty:    { color: "#64748b", fontSize: 13, fontStyle: "italic" },
  loadMoreBtn:  { paddingVertical: 10, alignItems: "center" },
  loadMoreText: { fontSize: 12, fontWeight: "600", color: "#475569" },
  logEntry:     { flexDirection: "row", gap: 10, paddingVertical: 3, paddingHorizontal: 2 },
  logEntryAlt:  { backgroundColor: "rgba(255,255,255,0.04)" },
  logIndex: {
    fontSize: 11, color: "#475569",
    fontVariant: ["tabular-nums"], lineHeight: 18,
  },
  logText: { flex: 1, fontSize: 12, color: "#cbd5e1", lineHeight: 18 },
});
