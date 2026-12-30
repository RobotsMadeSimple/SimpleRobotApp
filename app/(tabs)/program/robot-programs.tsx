import { DeleteIconButton } from "@/src/components/ui/DeleteIconButton";
import { ProgramListLayout, SortState, bySort, defaultSort, relativeTime } from "@/src/components/ui/ProgramListLayout";
import { BuiltProgram, ProgramSummary, imageDataUri } from "@/src/models/robotModels";
import { useBuiltPrograms, useBuiltProgramsLoaded, useConnected, useProgramSummaries } from "@/src/providers/RobotProvider";
import { isNotImplementedCommand, isUnsupportedCommand, robotClient } from "@/src/services/RobotConnectService";
import { router } from "expo-router";
import { Box, Clock, Cpu, FileCode, FileDown, PlayCircle, Upload } from "lucide-react-native";
import { useEffect, useState } from "react";
import {
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { appAlert } from "@/src/components/ui/AppAlert";
import { Card, IconTile, InfoTip, SectionHeader, StatTile, StatusPill, accents, colors, spacing } from "@/src/components/ui/kit";
import { deleteProgram, isGcodeProgram, looksLikeGcode, setGcodeDraft } from "@/src/services/gcodeProgram";
import { ImportProgramTextSheet } from "@/src/components/ui/program/ImportProgramTextSheet";
import { downloadSrsFile, downloadTextFile, forgetSrsDownloadFolder, pickSrsFile, programToSrsFile } from "@/src/services/srsFile";

// ── Program Row ────────────────────────────────────────────────────────────────

function ProgramRow({
  name,
  description,
  stepCount,
  lastUpdatedUnixMs,
  image,
  isBuilt,
  gcodeFile,
  onPress,
  onDelete,
  onExport,
}: {
  name: string;
  description: string;
  stepCount: number | null;
  lastUpdatedUnixMs?: number;
  image: string | null;
  isBuilt: boolean;
  /** Set for a G-code program: the file it runs. */
  gcodeFile?: string;
  onPress: () => void;
  onDelete?: () => void;
  /** Download as a file: Simple Robot Script (.srs), or the G-code itself. */
  onExport?: () => void;
}) {
  const metaParts: string[] = [];
  if (gcodeFile) metaParts.push(gcodeFile);
  else if (stepCount !== null) metaParts.push(`${stepCount} step${stepCount !== 1 ? "s" : ""}`);
  if (lastUpdatedUnixMs) metaParts.push(`saved ${relativeTime(lastUpdatedUnixMs)}`);

  return (
    <Card onPress={onPress} padded={false} style={s.card}>
      <IconTile size={44} color={colors.background} style={s.thumb}>
        {image ? (
          <Image
            source={{ uri: imageDataUri(image)! }}
            style={s.thumbImage}
            resizeMode="cover"
          />
        ) : gcodeFile ? (
          <FileCode size={22} color={accents.purple} />
        ) : (
          <Box size={22} color={colors.textFaint} />
        )}
      </IconTile>

      <View style={s.cardBody}>
        <View style={s.nameRow}>
          <Text style={s.cardName} numberOfLines={1}>{name}</Text>
          {gcodeFile ? (
            <StatusPill label="G-CODE" tone="neutral" icon={<FileCode size={10} color={accents.purple} />} />
          ) : isBuilt && (
            <StatusPill label="BUILT" tone="accent" icon={<Cpu size={10} color={colors.accent} />} />
          )}
        </View>
        {!!description && <Text style={s.cardDesc} numberOfLines={2}>{description}</Text>}
        {metaParts.length > 0 && <Text style={s.cardMeta}>{metaParts.join("  ·  ")}</Text>}
      </View>

      {onExport && (
        <TouchableOpacity onPress={onExport} style={s.exportBtn} hitSlop={6} activeOpacity={0.6}
          accessibilityRole="button" accessibilityLabel={gcodeFile ? `Download ${name} as G-code` : `Download ${name} as text (.srs)`}>
          <FileDown size={17} color={colors.textMuted} />
        </TouchableOpacity>
      )}
      {onDelete && <DeleteIconButton onPress={onDelete} style={s.deleteBtn} />}
    </Card>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────────

type RegularCard =
  | { summary: ProgramSummary; bp: BuiltProgram; isBuilt: true }
  | { summary: ProgramSummary; isBuilt: false };

function syntheticSummary(bp: BuiltProgram): ProgramSummary {
  return {
    name: bp.name, description: bp.description, status: "Ready",
    currentStepDescription: "", currentStepNumber: 0, maxStepCount: bp.steps.length,
    errorDescription: "", warningDescription: "", currentPointName: "",
    start: false, stop: false, reset: false, abort: false,
  };
}

function live(bp: BuiltProgram, summaries: ProgramSummary[]) {
  return summaries.find(p => p.name === bp.name) ?? null;
}

function matchesSearch(name: string, description: string, q: string) {
  if (!q) return true;
  return name.toLowerCase().includes(q) || description.toLowerCase().includes(q);
}

function sortRegular(cards: RegularCard[], sort: SortState): RegularCard[] {
  // A card that only exists on the robot has no saved timestamp, so it sorts as 0 —
  // last under "newest first", first under "oldest first". Same as before direction
  // was selectable, where it could only ever land at the bottom.
  return [...cards].sort(bySort<RegularCard>(
    sort,
    c => c.summary.name,
    c => (c.isBuilt ? (c.bp.lastUpdatedUnixMs ?? 0) : 0),
  ));
}

// ── Screen ────────────────────────────────────────────────────────────────────

export default function RobotProgramsScreen() {
  const programSummaries = useProgramSummaries();
  const builtPrograms    = useBuiltPrograms();
  const programsLoaded   = useBuiltProgramsLoaded();
  const connected        = useConnected();
  const [images, setImages] = useState<Record<string, string | null>>({});
  const [search, setSearch] = useState("");
  const [sort, setSort]     = useState<SortState>(defaultSort());
  const [importFile, setImportFile] = useState<{ fileName: string; text: string } | null>(null);

  useEffect(() => robotClient.onProgramImages(setImages), []);

  // Every built name (routines and background programs too) so none of them shows up again
  // as a robot-only program. Background programs have their own page.
  const builtNames      = new Set(builtPrograms.map(p => p.name));
  const regularPrograms = builtPrograms.filter(bp => !bp.isRoutine && !bp.isBackground);

  const regularCards: RegularCard[] = regularPrograms.map(bp => ({
    summary: live(bp, programSummaries) ?? syntheticSummary(bp),
    bp, isBuilt: true,
  }));
  const externalCards: RegularCard[] = programSummaries
    .filter(p => !builtNames.has(p.name))
    .map(p => ({ summary: p, isBuilt: false }));

  const q = search.trim().toLowerCase();

  const filteredRegular  = sortRegular(
    regularCards.filter(c => matchesSearch(c.summary.name, c.summary.description, q)), sort
  );
  const filteredExternal = externalCards.filter(c =>
    matchesSearch(c.summary.name, c.summary.description, q)
  );
  const allRegularCards  = [...filteredRegular, ...filteredExternal];

  const isEmpty    = regularCards.length === 0 && externalCards.length === 0;
  const hasResults = allRegularCards.length > 0;

  function handleDelete(name: string) {
    appAlert("Delete Program", `Delete "${name}" from the robot? This cannot be undone.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => { deleteProgram(name, builtPrograms).catch(() => {}); } },
    ]);
  }

  // Simple Robot Script (.srs) export / import (controller docs/program-language.md §6.12).
  async function handleExport(bp: BuiltProgram) {
    try {
      const gcodeFile = isGcodeProgram(bp) ? bp.steps[0].gcodeFile : undefined;
      const saved = gcodeFile
        ? await downloadTextFile(gcodeFile, await robotClient.getGcodeFile(gcodeFile))
        : await downloadSrsFile(bp.name, await programToSrsFile(bp));
      if (saved) {
        appAlert("Downloaded", `Saved ${saved.fileName} to ${saved.folder}.`, [
          { text: "Change folder", onPress: () => { void forgetSrsDownloadFolder(); } },
          { text: "OK", style: "cancel" },
        ]);
      }
    } catch (e) {
      appAlert("Download Failed", isNotImplementedCommand(e) || isUnsupportedCommand(e)
        ? "This controller cannot turn programs into text yet."
        : e instanceof Error ? e.message : String(e));
    }
  }

  async function handleImport() {
    try {
      const file = await pickSrsFile();
      if (!file) return;
      if (looksLikeGcode(file.fileName, file.text)) {
        setGcodeDraft(file);
        router.navigate("/program/gcode-editor");
      } else setImportFile(file);
    } catch (e) {
      appAlert("Import Failed", e instanceof Error ? e.message : String(e));
    }
  }

  // Summary numbers, all from state already held by the provider.
  // Background programs live on their own page, so they are left out of every number here.
  const backgroundNames = new Set(builtPrograms.filter(bp => bp.isBackground).map(bp => bp.name));
  const runningNow = programSummaries.filter(
    p => !backgroundNames.has(p.name) && (p.status === "Running" || p.status === "Starting" || p.status === "Finishing")
  ).length;
  const stepTotal  = regularPrograms.reduce((n, bp) => n + bp.steps.length, 0);
  const lastSaved  = regularPrograms.reduce((ms, bp) => Math.max(ms, bp.lastUpdatedUnixMs ?? 0), 0);

  const headerStats = isEmpty ? null : (
    <View style={s.statRow}>
      <StatTile
        label="Programs"
        value={regularCards.length + externalCards.length}
        icon={Box}
        hint={externalCards.length > 0 ? `${externalCards.length} on robot only` : undefined}
        style={s.statTile}
      />
      <StatTile
        label="Running now"
        value={runningNow}
        icon={PlayCircle}
        tint={runningNow > 0 ? [colors.success, colors.successSoft] : undefined}
        style={s.statTile}
      />
      <StatTile label="Steps total" value={stepTotal} icon={Cpu} style={s.statTile} />
      {lastSaved > 0 && <StatTile label="Last saved" value={relativeTime(lastSaved)} icon={Clock} style={s.statTile} />}
    </View>
  );

  return (
    <ProgramListLayout
      title="Programs"
      subtitle="Programs stored on the robot — tap one to monitor or run it"
      crumbs={[{ label: "Program", href: "/program" }, { label: "Programs" }]}
      accentColor={colors.accent}
      addLabel="New Program"
      addOption="Robot program"
      addIcon={color => <Cpu size={18} color={color} />}
      addHint="Build it from steps: moves, waits, inputs and outputs"
      onAdd={() => router.navigate("/program/builder")}
      loading={connected && !programsLoaded}
      moreAdds={[{
        label: "G-code program",
        hint: "Write G-code, or open a file from your CAM program",
        icon: color => <FileCode size={18} color={color} />,
        onPress: () => { setGcodeDraft(null); router.navigate("/program/gcode-editor"); },
      }, {
        label: "Import from file",
        hint: "A program (.srs) or G-code (.nc, .gcode, .tap) file",
        icon: color => <Upload size={18} color={color} />,
        onPress: handleImport,
      }]}
      search={search}
      onSearchChange={setSearch}
      sort={sort}
      onSortChange={setSort}
      isEmpty={isEmpty}
      hasResults={hasResults}
      emptyIcon={<Box size={32} color={colors.textFaint} />}
      emptyTitle="No Programs"
      emptySubtitle="Create a program below to get started."
      headerStats={headerStats}
    >
      <SectionHeader
        title="Programs"
        right={
          <InfoTip text="BUILT programs were made in the step builder and can be edited here. Programs without the badge exist only on the controller. G-CODE programs run a G-code file. Download a program with its download icon: a text file (.srs), or its G-code. New Program can also import either kind of file." />
        }
      />
      {allRegularCards.map(c => (
        <ProgramRow
          key={c.summary.name}
          name={c.summary.name}
          description={c.summary.description}
          stepCount={c.isBuilt ? c.bp.steps.length : null}
          lastUpdatedUnixMs={c.isBuilt ? c.bp.lastUpdatedUnixMs : undefined}
          image={images[c.summary.name] ?? null}
          isBuilt={c.isBuilt}
          gcodeFile={c.isBuilt && isGcodeProgram(c.bp) ? c.bp.steps[0].gcodeFile : undefined}
          onPress={() => router.navigate(`/(tabs)/program/monitor-program?name=${encodeURIComponent(c.summary.name)}`)}
          onDelete={c.isBuilt ? () => handleDelete(c.summary.name) : undefined}
          onExport={c.isBuilt ? () => handleExport(c.bp) : undefined}
        />
      ))}

      <ImportProgramTextSheet
        file={importFile}
        existingNames={builtPrograms.map(p => p.name)}
        onClose={() => setImportFile(null)}
        onImported={name => {
          setImportFile(null);
          appAlert("Program Imported", `"${name}" was saved to the robot.`);
        }}
      />
    </ProgramListLayout>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  statRow:  { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  statTile: { flex: 1, minWidth: 130 },
  card: {
    flexDirection: "row", alignItems: "center",
    padding: spacing.md + 2, gap: spacing.md,
  },
  thumb:      { overflow: "hidden" },
  thumbImage: { width: 44, height: 44 },
  cardBody:   { flex: 1, gap: 2 },
  nameRow:    { flexDirection: "row", alignItems: "center", gap: 7, flexWrap: "wrap" },
  cardName:   { fontSize: 15, fontWeight: "700", color: colors.text, flexShrink: 1 },
  cardDesc:   { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  cardMeta:   { fontSize: 11, color: colors.textFaint, marginTop: 2 },

  deleteBtn: { padding: 4 },
  exportBtn: { padding: 4 },
});
