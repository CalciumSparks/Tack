import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import { FloatingPanelView } from "./views/FloatingPanelView";
import { CaptureOverlayView } from "./views/CaptureOverlayView";
import { EditorView } from "./views/EditorView";
import { PinView } from "./views/PinView";
import { RecorderHudView } from "./views/RecorderHudView";
import { VideoEditorView } from "./views/VideoEditorView";
import { SettingsView } from "./views/SettingsView";
import { MagnifierView } from "./views/tools/MagnifierView";
import { ColorPickerView } from "./views/tools/ColorPickerView";
import { RulerView } from "./views/tools/RulerView";
import { CrosshairView } from "./views/tools/CrosshairView";
import { FocusView } from "./views/tools/FocusView";
import { ScreenDrawView } from "./views/tools/ScreenDrawView";

const params = new URLSearchParams(window.location.search);
const view = params.get("view") ?? "panel";
const pinId = params.get("id") ?? "";

function Root() {
  switch (view) {
    case "overlay":
      return <CaptureOverlayView />;
    case "editor":
      return <EditorView />;
    case "pin":
      return <PinView pinId={pinId} />;
    case "recorder":
      return <RecorderHudView />;
    case "video-editor":
      return <VideoEditorView />;
    case "settings":
      return <SettingsView />;
    case "magnifier":
      return <MagnifierView />;
    case "colorpicker":
      return <ColorPickerView />;
    case "ruler":
      return <RulerView />;
    case "crosshair":
      return <CrosshairView />;
    case "focus":
      return <FocusView />;
    case "screendraw":
      return <ScreenDrawView />;
    default:
      return <FloatingPanelView />;
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
