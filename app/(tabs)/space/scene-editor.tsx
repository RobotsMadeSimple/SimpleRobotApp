import { Redirect } from "expo-router";

// The scene editor was merged into the 3D View (a collapsible panel beside/under the viewer).
// This route now just forwards there so any existing links keep working.
export default function SceneEditorScreen() {
  return <Redirect href="/space/view-3d" />;
}
