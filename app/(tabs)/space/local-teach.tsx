import { router, useLocalSearchParams } from "expo-router";
import React, { useMemo, useState } from "react";
import { Text, View } from "react-native";
import Svg, { Circle, Line, Rect, Text as SvgText } from "react-native-svg";
import { Crosshair, Save } from "lucide-react-native";

import { appAlert } from "@/src/components/ui/AppAlert";
import { cs } from "@/src/components/ui/calibration/calibrationStyles";
import { Notice } from "@/src/components/ui/calibration/Notice";
import { Attention, type Requirement, StepFooter } from "@/src/components/ui/calibration/StepRequirements";
import { useJogSpeeds } from "@/src/components/ui/calibration/useJogSpeeds";
import { WizardStepper } from "@/src/components/ui/calibration/WizardStepper";
import type { Cell3DPreview, Cell3DSet } from "@/src/components/ui/cell3d/bridge";
import JogPad from "@/src/components/ui/JogPad";
import { Button, buttonTextColor, Card, Chip, ChipGroup, colors, FormRow, Input, PageHeader, PositionReadout, RadioRow } from "@/src/components/ui/kit";
import { NotConnectedOverlay } from "@/src/components/ui/NotConnectedOverlay";
import { fitLocal, inLocal, type LocalMethod, type LocalPointKey, methodPoints, type Vec3 } from "@/src/components/space/localFit";
import { SpaceEditLayout, SpacePreview3D } from "@/src/components/space/space3d";
import type { Local } from "@/src/models/robotModels";
import { useLocals, useRobotStatus, useTools } from "@/src/providers/RobotProvider";
import { robotClient } from "@/src/services/RobotConnectService";

const METHODS: { value: LocalMethod; title: string; subtitle: string }[] = [
  { value: "1pt", title: "Origin only", subtitle: "Moves the zero. The axes stay parallel to the robot's." },
  { value: "2pt", title: "Origin and X direction", subtitle: "For something level that is turned, like a fixture on the table." },
  { value: "3pt", title: "Origin, X and Y direction", subtitle: "For a surface that is also tilted: the frame lies flat on it." },
];

const POINTS: Record<LocalPointKey, { step: string; title: string; todo: string; how: string }> = {
  origin: { step: "Origin", title: "The origin", todo: "Teach the origin", how: "Jog the tool tip to where X0 Y0 Z0 should be, such as a corner of the fixture." },
  x: { step: "X", title: "A point along X", todo: "Teach a point along X", how: "Jog along the edge that X should follow. The further from the origin, the more exact the angle." },
  y: { step: "Y", title: "A point on the Y side", todo: "Teach a point on the Y side", how: "Jog to any point on the surface, on the side Y should point to. It does not have to be square to X." },
};

// Fine steps for landing on the point, Slow and Normal for getting there.
const SPEEDS = ["0.1mm", "1mm", "10mm", "Slow", "Normal"];
/** No "-0.00". */
const tidy = (n: number) => (Math.abs(n) < 0.005 ? 0 : n);
const fmt = (n: number, d = 2) => (Number.isFinite(n) ? tidy(n).toFixed(d) : "—");

/**
 * Local calibration wizard: Setup → one step per point → Review. Turns one, two or three jogged
 * positions into a local's offset and rotation (localFit.ts). `id` recalibrates that local, which
 * keeps its id so everything that uses it follows; `name` starts a new one with that name.
 */
export default function LocalTeachScreen() {
  const { id, name } = useLocalSearchParams<{ id?: string; name?: string }>();
  const locals = useLocals();
  const existing = id ? locals.find(l => l.id === id) ?? null : null;
  // Keyed on the local, so its name still fills in when the list arrives late.
  return <LocalWizard key={existing?.id ?? "new"} existing={existing} initialName={name} />;
}

function LocalWizard({ existing, initialName }: { existing: Local | null; initialName?: string }) {
  const locals = useLocals();
  const tools = useTools();
  const activeTool = useRobotStatus().activeTool || "None";

  const [step, setStep] = useState(0);
  const [name, setName] = useState(existing?.name ?? initialName ?? "");
  const [method, setMethod] = useState<LocalMethod>("2pt");
  const [taught, setTaught] = useState<Partial<Record<LocalPointKey, Vec3>>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const points = methodPoints(method);
  const steps = ["Setup", ...points.map(k => POINTS[k].step), "Review"];
  const fit = useMemo(() => fitLocal(method, taught), [method, taught]);
  const trimmed = name.trim();
  const nameTaken = locals.some(l => l.name.trim().toLowerCase() === trimmed.toLowerCase() && l.id !== existing?.id);

  let reachable = 0;
  if (trimmed && !nameTaken) {
    reachable = 1;
    for (const k of points) { if (!taught[k]) break; reachable++; }
  }
  const goto = (k: number) => setStep(Math.min(k, reachable));

  const marks = useMemo<Cell3DSet[]>(() => [{
    kind: "marks", id: "taught",
    positions: methodPoints(method).filter(k => taught[k]).map(k => ({ ...taught[k]!, name: POINTS[k].step })),
  }], [method, taught]);
  const preview = useMemo<Cell3DPreview | null>(
    () => (fit?.ok ? { kind: "local", id: existing?.id || undefined, name: trimmed || "New local", pose: fit.pose } : null),
    [fit, existing?.id, trimmed]);

  const done = () => (router.canGoBack() ? router.back() : router.replace("/space/locals"));
  const save = async () => {
    if (!fit?.ok) return;
    setSaving(true);
    setSaveError(null);
    const q = (v: number) => Math.round(v * 1e4) / 1e4;
    const p = fit.pose;
    const pose = { x: q(p.x), y: q(p.y), z: q(p.z), rx: q(p.rx), ry: q(p.ry), rz: q(p.rz) };
    try {
      if (existing) await robotClient.editLocal(existing.name, { ...pose, newName: trimmed !== existing.name ? trimmed : undefined });
      else await robotClient.createLocal({ name: trimmed, ...pose });
      done();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };

  const leave = (go: () => void) => {
    if (!Object.keys(taught).length) { go(); return; }
    appAlert("Leave the wizard?", "The taught points will be discarded and nothing is saved.", [
      { text: "Stay", style: "cancel" },
      { text: "Leave", style: "destructive", onPress: go },
    ]);
  };

  let body: React.ReactNode;
  if (step === 0) {
    const requirements: Requirement[] = [
      { key: "name", label: "Name the local", met: !!trimmed },
      { key: "unique", label: "Name not used by another local", met: !nameTaken, hint: "Pick another name, or open that local and calibrate it from there." },
      { key: "tool", label: "A tool is active", met: activeTool !== "None", optional: true, hint: "Without a tool, the flange is measured instead of the tool's tip." },
    ];
    body = (
      <View style={cs.step}>
        <Card style={cs.cardGap}>
          <FormRow label="Local name">
            <Input value={name} onChangeText={setName} placeholder="e.g. Fixture 1" autoCapitalize="words" returnKeyType="done" />
          </FormRow>
        </Card>
        <Card style={cs.cardGap}>
          <Text style={cs.label}>What to measure</Text>
          {METHODS.map(m => <RadioRow key={m.value} title={m.title} subtitle={m.subtitle} selected={method === m.value} onPress={() => setMethod(m.value)} />)}
          <FrameDiagram points={points} taught={taught} />
        </Card>
        <Attention show={activeTool === "None"} tag="Recommended">
          <Card style={cs.cardGap}>
            <Text style={cs.label}>Active tool</Text>
            <ChipGroup>
              {["None", ...tools.map(t => t.name)].map(n => <Chip key={n} label={n} selected={activeTool === n} onPress={() => robotClient.setActiveTool(n)} />)}
            </ChipGroup>
            <Text style={cs.caption}>A pointed tool is best. Use the same tip for every point.</Text>
          </Card>
        </Attention>
        <StepFooter requirements={requirements} nextLabel="Next: Origin" onNext={() => goto(1)} />
      </View>
    );
  } else if (step <= points.length) {
    const k = points[step - 1];
    body = (
      <TeachPointStep key={k} point={k} points={points} taught={taught} problem={fit && !fit.ok && fit.point === k ? fit.error : null}
        onTeach={p => setTaught(t => ({ ...t, [k]: p }))} onBack={() => goto(step - 1)} onNext={() => goto(step + 1)}
        nextLabel={`Next: ${steps[step + 1]}`} />
    );
  } else {
    const upsideDown = !!fit?.ok && fit.tilt > 90;
    const requirements: Requirement[] = [
      { key: "fit", label: fit && !fit.ok ? fit.error : "The points give a frame", met: !!fit?.ok, hint: "Go back and teach that point further away." },
      ...(fit?.ok && fit.xLength != null
        ? [{ key: "far", label: "Points at least 50 mm apart", met: Math.min(fit.xLength, fit.yLength ?? Infinity) >= 50, optional: true,
             hint: "Being 0.5 mm off over a short distance turns the frame a lot. Use points further apart if you can." }] : []),
      ...(method === "3pt" ? [{ key: "up", label: "Z points up", met: !upsideDown, optional: true, hint: "Z points down into the surface. Teach the Y point on the other side of the X edge." }] : []),
    ];
    body = (
      <View style={cs.step}>
        {fit?.ok && (
          <Card style={cs.cardGap}>
            <Text style={cs.label}>{trimmed}</Text>
            <Stat label="Origin" value={`${fmt(fit.pose.x)}, ${fmt(fit.pose.y)}, ${fmt(fit.pose.z)} mm`} />
            <Stat label="Turned (RZ)" value={`${fmt(fit.pose.rz)}°`} />
            {method === "3pt" && <Stat label="Tilt" value={`${fmt(upsideDown ? 180 - fit.tilt : fit.tilt)}°`} />}
            {fit.xLength != null && <Stat label="Origin to the X point" value={`${fmt(fit.xLength, 1)} mm`} />}
            {fit.yLength != null && <Stat label="X edge to the Y point" value={`${fmt(fit.yLength, 1)} mm`} />}
          </Card>
        )}
        {fit?.ok && <LiveInLocal pose={fit.pose} />}
        {!!saveError && <Notice tone="danger" title="Couldn't save">{saveError}</Notice>}
        <StepFooter requirements={requirements} nextLabel={saving ? "Saving…" : existing ? "Save" : "Create local"}
          nextIcon={<Save size={16} color={buttonTextColor("primary")} />} busy={saving} onBack={() => goto(points.length)} onNext={save} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <NotConnectedOverlay />
      <PageHeader
        title={existing ? `Calibrate ${existing.name}` : "Calibrate a Local"}
        subtitle="Touch a few points and the frame is worked out"
        crumbs={[{ label: "Space", href: "/space" }, { label: "Locals", href: "/space/locals" }, { label: "Calibrate" }]}
        onBack={() => leave(() => router.dismissTo("/space/locals"))}
        onNavigate={href => leave(() => router.navigate(href as never))}
      />
      <SpaceEditLayout
        form={<>
          <WizardStepper steps={steps} current={step} reachable={reachable} onStep={goto} />
          {body}
        </>}
        viewer={step > 0 ? (fill => (
          <SpacePreview3D preview={preview} sets={marks} hint={preview ? undefined : "Taught points appear here"} collapsible={!fill} fill={fill} />
        )) : null}
      />
    </View>
  );
}

function TeachPointStep({ point, points, taught, problem, onTeach, onBack, onNext, nextLabel }: {
  point: LocalPointKey; points: LocalPointKey[]; taught: Partial<Record<LocalPointKey, Vec3>>;
  /** What is wrong with where it was taught. */
  problem: string | null;
  onTeach: (p: Vec3) => void; onBack: () => void; onNext: () => void; nextLabel: string;
}) {
  const status = useRobotStatus();
  const jogSpeeds = useJogSpeeds();
  const [speed, setSpeed] = useState("1mm");
  const mine = taught[point];
  const requirements: Requirement[] = [
    { key: "taught", label: POINTS[point].todo, met: !!mine, hint: "Jog the tool tip there, then press Teach." },
    ...(problem ? [{ key: "far", label: problem, met: false, hint: "Jog further away and press Teach again." }] : []),
  ];
  return (
    <View style={cs.step}>
      <View style={cs.panes}>
        <View style={cs.pane}>
          <Card style={cs.cardGap}>
            <Text style={cs.label}>Point {points.indexOf(point) + 1} of {points.length}</Text>
            <Text style={cs.strong}>{POINTS[point].title}</Text>
            <Text style={cs.body}>{POINTS[point].how}</Text>
            <FrameDiagram points={points} taught={taught} active={point} />
            <Attention show={!mine} tag="Jog there, then Teach">
              <View style={cs.buttons}>
                <Button label={mine ? "Teach again" : "Teach"} icon={<Crosshair size={16} color={buttonTextColor("primary")} />} style={cs.grow}
                  onPress={() => onTeach({ x: status.x, y: status.y, z: status.z })} />
              </View>
            </Attention>
            {mine && <Text style={[cs.mono, { textAlign: "center" }]}>Taught  X {fmt(mine.x)}  Y {fmt(mine.y)}  Z {fmt(mine.z)}</Text>}
          </Card>
        </View>
        <View style={cs.pane}>
          <Card style={cs.cardGap}>
            <PositionReadout card={false} axes={[
              { label: "X", value: status.x, unit: "mm" }, { label: "Y", value: status.y, unit: "mm" }, { label: "Z", value: status.z, unit: "mm" },
            ]} />
          </Card>
          <Card style={[cs.cardGap, { alignItems: "center" }]}>
            <ChipGroup>{SPEEDS.map(s => <Chip key={s} label={s} selected={speed === s} onPress={() => setSpeed(s)} />)}</ChipGroup>
            <JogPad jogMode="XYZ" selectedSpeed={speed} speedOverrides={jogSpeeds} />
            <Text style={cs.caption}>Steps move once per tap; Slow and Normal move while held.</Text>
          </Card>
        </View>
      </View>
      <StepFooter requirements={requirements} nextLabel={nextLabel} onBack={onBack} onNext={onNext} />
    </View>
  );
}

/** Where the tool is in the new frame: touch something at a known place to check it before saving. */
function LiveInLocal({ pose }: { pose: Parameters<typeof inLocal>[0] }) {
  const status = useRobotStatus();
  const at = inLocal(pose, status);
  const p = { x: tidy(at.x), y: tidy(at.y), z: tidy(at.z) };
  return (
    <Card style={cs.cardGap}>
      <Text style={cs.label}>The tool, measured in this local</Text>
      <PositionReadout card={false} axes={[{ label: "X", value: p.x, unit: "mm" }, { label: "Y", value: p.y, unit: "mm" }, { label: "Z", value: p.z, unit: "mm" }]} />
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <View style={cs.rowBetween}><Text style={cs.body}>{label}</Text><Text style={cs.mono}>{value}</Text></View>;
}

/** A turned fixture with the points to touch; the one to teach now is filled. */
function FrameDiagram({ points, taught, active }: { points: LocalPointKey[]; taught: Partial<Record<LocalPointKey, unknown>>; active?: LocalPointKey }) {
  const AT: Record<LocalPointKey, [number, number]> = { origin: [48, 104], x: [172, 104], y: [84, 36] };
  const turned = points.length > 1;
  return (
    <View style={{ alignItems: "center" }} accessible accessibilityRole="image" accessibilityLabel="Where the points are on the fixture">
      <Svg width={230} height={140} viewBox="0 0 230 140">
        <Rect x={48} y={24} width={140} height={80} rx={4} fill={colors.surfaceMuted} stroke={colors.borderStrong} transform={turned ? "rotate(-6 48 104)" : undefined} />
        <Line x1={48} y1={104} x2={212} y2={104} stroke={colors.danger} strokeWidth={2} transform={turned ? "rotate(-6 48 104)" : undefined} />
        <Line x1={48} y1={104} x2={48} y2={10} stroke={colors.success} strokeWidth={2} transform={turned ? "rotate(-6 48 104)" : undefined} />
        <SvgText x={216} y={turned ? 90 : 108} fontSize={12} fontWeight="700" fontFamily="sans-serif" fill={colors.danger}>X</SvgText>
        <SvgText x={turned ? 26 : 34} y={16} fontSize={12} fontWeight="700" fontFamily="sans-serif" fill={colors.success}>Y</SvgText>
        {points.map((k, i) => {
          const [px, py] = AT[k], a = (-6 * Math.PI) / 180, dx = px - 48, dy = py - 104;
          const x = 48 + dx * Math.cos(a) - dy * Math.sin(a), y = 104 + dx * Math.sin(a) + dy * Math.cos(a);
          const on = k === active, ok = !!taught[k];
          return (
            <React.Fragment key={k}>
              <Circle cx={x} cy={y} r={11} fill={on ? colors.accent : ok ? colors.success : colors.surface} stroke={on ? colors.accent : ok ? colors.success : colors.textMuted} strokeWidth={2} />
              <SvgText x={x} y={y + 4} fontSize={12} fontWeight="700" fontFamily="sans-serif" textAnchor="middle" fill={on || ok ? colors.onAccent : colors.textMuted}>{i + 1}</SvgText>
            </React.Fragment>
          );
        })}
      </Svg>
    </View>
  );
}
