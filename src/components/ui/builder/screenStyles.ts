import { StyleSheet } from "react-native";
import { accents, colors, radii, shadows, spacing } from "@/src/components/ui/kit";

/** The program editor's page: shared by the program builder and the G-code editor so they look the same. */
export const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content:   { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },

  // ── Wide (desktop) two-pane layout ──────────────────────────────────────────
  wideRow: {
    flex: 1, flexDirection: "row",
    width: "100%", maxWidth: 1200, alignSelf: "center",
  },
  widePaneLeft: {
    width: 380, flexGrow: 0, flexShrink: 0,
    borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.border,
  },
  widePaneLeftContent: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  widePaneRight: { flex: 1 },
  wideStepsContent: { width: "100%", maxWidth: 720, alignSelf: "center" },
  // Compact header-slot save buttons (wide layout only).
  headerSaveBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: spacing.sm, backgroundColor: colors.accent, borderRadius: radii.md,
    paddingVertical: spacing.sm, paddingHorizontal: 20, minWidth: 96,
    ...shadows.soft,
  },
  headerSaveText: { fontSize: 14, fontWeight: "700", color: colors.onAccent },
  headerUploadBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: spacing.sm, backgroundColor: colors.successSoft, borderRadius: radii.md,
    borderWidth: 1.5, borderColor: "#86efac",
    paddingVertical: spacing.sm, paddingHorizontal: 14,
  },
  headerUploadText: { fontSize: 13, fontWeight: "600", color: colors.success },

  // Multi-select toolbar
  selectBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  selectCount: { fontSize: 15, fontWeight: "700", color: colors.text },
  selectActions: { flex: 1 },
  selectActionsContent: { gap: spacing.sm, alignItems: "center", flexGrow: 1, justifyContent: "flex-end" },
  selectAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: spacing.sm,
    borderRadius: radii.sm,
    backgroundColor: colors.background,
  },
  selectActionText: { fontSize: 13, fontWeight: "700", color: colors.accent },
  selectActionDisabled: { opacity: 0.4 },

  metaCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    overflow: "hidden",
    ...shadows.soft,
  },
  nameInput: {
    fontSize: 17, fontWeight: "700", color: colors.text,
    paddingHorizontal: spacing.lg, paddingVertical: 14,
  },
  metaSep:  { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  descInput: {
    fontSize: 14, color: colors.textMuted,
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },

  metaRow: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  metaRowLabel: { fontSize: 13, fontWeight: "600", color: colors.textSecondary, flex: 1 },
  metaRowValue: { fontSize: 12, maxWidth: 180 },

  // Cover image row
  imageRow: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: 14,
  },
  imagePreviewWrap: {
    width: 72, height: 72, borderRadius: radii.md, overflow: "hidden",
  },
  imagePreview: { width: 72, height: 72 },
  imagePreviewPlaceholder: {
    width: 72, height: 72, borderRadius: radii.md,
    backgroundColor: colors.background, borderWidth: 1.5,
    borderColor: colors.border, borderStyle: "dashed",
    justifyContent: "center", alignItems: "center",
  },
  imageActions: { flex: 1, gap: spacing.sm },
  imageBtn: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
    borderWidth: 1.5, borderColor: colors.accentBorder, borderRadius: radii.sm,
    paddingVertical: spacing.sm, paddingHorizontal: spacing.md,
    backgroundColor: colors.accentSoft,
  },
  imageBtnText: { fontSize: 13, fontWeight: "600", color: colors.accent },

  sectionLabel: {
    fontSize: 11, fontWeight: "700", color: colors.textMuted, letterSpacing: 0.8,
  },
  sectionLabelRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  headerExitBtn: {
    flexDirection: "row", alignItems: "center", gap: spacing.xs + 2,
    backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
  },
  headerExitText: { color: colors.textSecondary, fontSize: 13, fontWeight: "600" },
  sectionCount: {
    fontSize: 11, fontWeight: "700", color: colors.textFaint,
    backgroundColor: colors.surface, borderRadius: radii.pill,
    paddingHorizontal: spacing.sm, paddingVertical: 1,
  },

  emptySteps: {
    backgroundColor: colors.surface, borderRadius: radii.lg, paddingVertical: spacing.xxl,
    alignItems: "center", gap: spacing.sm,
    ...shadows.soft,
  },
  emptyStepsText: { fontSize: 14, color: colors.textFaint },
  emptyStepsHint: {
    fontSize: 12.5, color: colors.textFaint, textAlign: "center",
    paddingHorizontal: spacing.xl, lineHeight: 17, opacity: 0.85,
  },

  // ── Variables card ──────────────────────────────────────────────────────────

  variablesCard: {
    backgroundColor: colors.surface, borderRadius: radii.lg, overflow: "hidden",
    ...shadows.soft,
    paddingVertical: spacing.xs,
  },
  varRow: {
    flexDirection: "row", alignItems: "center", gap: 10,
    paddingHorizontal: 14, paddingVertical: 10,
  },
  varSep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginHorizontal: 14 },
  varInfo: { flex: 1, minWidth: 0 },
  // Purple is the variables/routine accent used throughout this screen (name,
  // "fx" computed-value badge, Add Variable, paste) — now the kit's accents.purple.
  varName: { fontSize: 14, fontWeight: "700", color: accents.purple },
  varDesc: { fontSize: 12, color: colors.textFaint },
  varEmptyText: {
    fontSize: 13, color: colors.textFaint, paddingHorizontal: 14, paddingVertical: spacing.md,
    lineHeight: 18,
  },
  varAddBtn: {
    flexDirection: "row", alignItems: "center", gap: 6,
    paddingHorizontal: 14, paddingVertical: spacing.md,
  },
  varAddBtnBorder: {
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
  },
  varAddText: { fontSize: 13, fontWeight: "600", color: accents.purple },

  // Program-point row's Teach / Re-teach affordance.
  pointTeachBtn: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: 8, paddingVertical: 5,
    borderRadius: radii.sm, backgroundColor: colors.accentSoft,
  },
  pointTeachText: { fontSize: 12, fontWeight: "700", color: colors.accent },

  // ── Step cards ──────────────────────────────────────────────────────────────

  stepsList: {
    // each StepRow is its own card; InsertDivider provides spacing
  },
  dropAbove: { borderTopWidth: 2.5, borderTopColor: colors.accent },
  dropBelow: { borderBottomWidth: 2.5, borderBottomColor: colors.accent },
  // A body shown inline: its header row, and the cap that closes the block.
  bodyHeader: {
    flexDirection: "row", alignItems: "center", gap: 8,
    paddingVertical: 6, paddingRight: 4,
  },
  bodyBadge: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 5 },
  bodyBadgeText: { fontSize: 10, fontWeight: "800", letterSpacing: 0.5, color: colors.onAccent },
  bodyText: { fontSize: 12, color: colors.textSecondary },
  bodyEmpty: { fontSize: 12, color: colors.textFaint, fontStyle: "italic" },
  bodyAddBtn: {
    width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center",
    backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accentBorder,
  },
  bodyPasteBtn: {
    width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center",
    backgroundColor: accents.purpleSoft, borderWidth: 1, borderColor: accents.purpleBorder,
  },
  blockEnd: {
    height: 8, marginTop: 2, borderLeftWidth: 2, borderBottomWidth: 2, borderBottomLeftRadius: 8,
    width: 28, opacity: 0.6,
  },
  // Step search
  searchBar: {
    flexDirection: "row", alignItems: "center", gap: 8,
    backgroundColor: colors.surface, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border,
    paddingHorizontal: 10, paddingVertical: 4,
  },
  searchInput: { flex: 1, fontSize: 14, color: colors.text, paddingVertical: 6 },
  searchWrap: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, width: "100%", maxWidth: 720, alignSelf: "center" },
  searchCount: { fontSize: 11, fontWeight: "700", color: colors.textMuted },
  // Row actions sheet
  menuRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  menuLabel: { fontSize: 15, fontWeight: "600", color: colors.text },
  menuSub: { fontSize: 12, color: colors.textFaint, marginTop: 1 },

  stepCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderLeftWidth: 4,
    ...shadows.soft,
    overflow: "hidden",
  },

  stepCardHeader: {
    flexDirection: "row", alignItems: "center",
    paddingLeft: 10, paddingRight: 10, paddingVertical: 14,
    gap: 10,
  },

  stepCardIcon: {
    width: 36, height: 36, borderRadius: radii.md,
    justifyContent: "center", alignItems: "center",
    flexShrink: 0,
  },
  stepCardIconSmall: { width: 30, height: 30, borderRadius: radii.md },

  stepCardText:   { flex: 1, minWidth: 0, gap: 1 },
  stepCardType:   { fontSize: 10, fontWeight: "700", letterSpacing: 0.5 },
  stepCardName:   { fontSize: 14, fontWeight: "600", color: colors.text },
  stepCardDetail: { fontSize: 12, color: colors.textMuted },
  stepCardStatus: { fontSize: 12, color: colors.accentFaded, fontStyle: "italic" },
  cardAction:     { padding: spacing.xs },

  dragHandle: {
    paddingHorizontal: 2,
    justifyContent: "center", alignItems: "center",
  },

  // Drag visual feedback
  draggingItem: { opacity: 0.35 },
  dropTargetItemTop: {
    borderTopWidth: 2.5,
    borderTopColor: colors.accent,
  },
  dropTargetItemBottom: {
    borderBottomWidth: 2.5,
    borderBottomColor: colors.accent,
  },

  // ── Inner card (inside loop) ─────────────────────────────────────────────────

  innerCard: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: colors.surfaceMuted,
    borderRadius: radii.sm,
    borderLeftWidth: 3,
    paddingLeft: 10, paddingRight: spacing.sm, paddingVertical: spacing.md,
    gap: spacing.sm,
  },

  // ── Loop expanded body ───────────────────────────────────────────────────────

  loopCardBody: {
    borderTopWidth: 1,
    paddingHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 6,
    gap: spacing.xs,
  },
  // Purple, matching the variables/routine accent above — no kit token.
  loopEmptyText: {
    fontSize: 12, color: "#c4b5fd", fontStyle: "italic",
    paddingVertical: 6,
  },
  loopAddRow: {
    flexDirection: "row", gap: spacing.sm,
    paddingTop: spacing.sm, marginTop: 2,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
  },
  loopAddBtn: {
    flexDirection: "row", alignItems: "center", gap: spacing.xs,
    paddingVertical: spacing.sm, paddingHorizontal: 10,
    borderWidth: 1, borderRadius: radii.sm,
    backgroundColor: "transparent",
  },
  loopAddText: { fontSize: 12, fontWeight: "600" },

  // Insert divider
  insertDivider: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 14, paddingVertical: 2, gap: 6,
  },
  insertDividerInner: { paddingHorizontal: spacing.sm, paddingVertical: 1 },
  insertLine: { flex: 1, height: 1, backgroundColor: colors.border },
  insertBtn: {
    width: 18, height: 18, borderRadius: radii.sm,
    backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accentBorder,
    justifyContent: "center", alignItems: "center",
  },
  insertPasteBtn: {
    width: 18, height: 18, borderRadius: radii.sm,
    backgroundColor: accents.purpleSoft, borderWidth: 1, borderColor: accents.purpleBorder,
    justifyContent: "center", alignItems: "center",
  },

  addRow: {
    flexDirection: "row", gap: 10,
  },
  addCard: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: spacing.sm, borderWidth: 1.5, borderColor: colors.accent, borderRadius: radii.lg,
    paddingVertical: 14, backgroundColor: "transparent",
  },
  addCardText: { fontSize: 14, fontWeight: "600", color: colors.accent },
  pasteCard: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: spacing.sm, borderWidth: 1.5, borderColor: accents.purple, borderRadius: radii.lg,
    paddingVertical: 14, paddingHorizontal: spacing.lg, backgroundColor: "transparent",
  },
  pasteCardText: { fontSize: 14, fontWeight: "600", color: accents.purple },

  // ── Scope overlay breadcrumb ───────────────────────────────────────────────

  scopeBreadcrumb: {
    flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.xs,
    paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
  scopeBreadcrumbRoot: { fontSize: 12, fontWeight: "600", color: colors.accent },
  scopeBreadcrumbItem: { fontSize: 12, fontWeight: "600", color: colors.textSecondary },
  scopeBreadcrumbCurrent: { fontSize: 12, fontWeight: "700", color: colors.text },

  // Wide-mode scope header — lives above the steps pane, not the whole screen
  scopeHeaderWide: { gap: 10, paddingVertical: spacing.sm, flexWrap: "nowrap" },
  scopeBackBtn: {
    width: 30, height: 30, borderRadius: radii.md, backgroundColor: colors.background,
    justifyContent: "center", alignItems: "center", flexShrink: 0,
  },
  scopeTrailWrap: {
    flex: 1, flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.xs,
  },
  // The block's step count, shown at the right of the wide scope header (moved out of the top bar).
  scopeStepCount: { fontSize: 13, color: colors.textSecondary, flexShrink: 0, marginLeft: spacing.sm },
  // Wide bottom action bar — editor tools left, Exit + Save right (mirrors the narrow footer).
  wideFooterBar: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
    width: "100%", maxWidth: 1200, alignSelf: "center",
    paddingHorizontal: spacing.lg, paddingTop: 10, paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
    backgroundColor: colors.background,
  },

  bottomBar: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md,
    paddingTop: 10, paddingBottom: 14,
    backgroundColor: colors.background,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
  },
  footerTools: { flexGrow: 0, flexShrink: 1 },
  footerToolsContent: { alignItems: "center" },
  footerUploadBtn: {
    width: 44, height: 44, borderRadius: radii.md, alignItems: "center", justifyContent: "center",
    borderWidth: 1.5, borderColor: colors.success, backgroundColor: colors.successSoft,
  },
  stopBtn: {
    width: 48, height: 48, borderRadius: radii.md, backgroundColor: colors.dangerSoft,
    justifyContent: "center", alignItems: "center",
  },
  saveBtn: {
    flexGrow: 1, flexShrink: 0, minWidth: 104, flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: spacing.sm, borderWidth: 1.5, borderColor: colors.accent, borderRadius: radii.md,
    paddingVertical: spacing.md, backgroundColor: colors.accentSoft,
  },
  saveBtnText: { fontSize: 15, fontWeight: "600", color: colors.accent },
  runBtn: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: spacing.sm, backgroundColor: colors.accent, borderRadius: radii.md, paddingVertical: spacing.md,
  },
  runBtnText: { fontSize: 15, fontWeight: "700", color: colors.onAccent },
});
