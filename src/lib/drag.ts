import type React from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

export function startWindowDragOnMouseDown(e: React.MouseEvent) {
  if (e.button !== 0 || e.detail !== 1) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest("button, input, select, textarea, a, [data-no-drag]")) return;
  getCurrentWindow().startDragging().catch(() => {});
}
