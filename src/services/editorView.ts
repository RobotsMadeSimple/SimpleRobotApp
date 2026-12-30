import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";
import type { EditorMode } from "@/src/models/robotModels";

// Blocks or Text: the view this person works in, remembered on this device. Every program opens in
// it, and the manual describes steps that way. An open editor keeps the view it is showing.

const KEY = "program.editorView";
let current: EditorMode | null = null;
const listeners = new Set<() => void>();

function put(view: EditorMode) {
  if (view === current) return;
  current = view;
  listeners.forEach(l => l());
}

AsyncStorage.getItem(KEY)
  .then(v => { if (current === null && (v === "blocks" || v === "text")) put(v); })
  .catch(() => {});

/** The remembered view; null until one is chosen. */
export const editorView = (): EditorMode | null => current;

export function setEditorView(view: EditorMode) {
  put(view);
  AsyncStorage.setItem(KEY, view).catch(() => {});
}

export function useEditorView(): EditorMode {
  return useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l); }; }, editorView, editorView) ?? "blocks";
}
