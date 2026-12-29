import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { tackApi } from "./tauri";
import type { AppSettings } from "./types";

export type ResolvedTheme = "dark" | "light";

const THEME_STORAGE_KEY = "tack_theme";

export function cacheTheme(theme: ResolvedTheme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore storage errors
  }
}

function readCachedTheme(): ResolvedTheme {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function useTheme(overrideTheme?: ResolvedTheme) {
  const [storedTheme, setStoredTheme] = useState<ResolvedTheme>(readCachedTheme);

  useEffect(() => {
    let active = true;
    tackApi
      .getSettings()
      .then((s) => {
        if (!active) return;
        const next: ResolvedTheme = s.theme === "light" ? "light" : "dark";
        setStoredTheme(next);
        cacheTheme(next);
      })
      .catch(() => {});

    const unsubPromise = listen<AppSettings>("tack://settings-updated", (e) => {
      const next: ResolvedTheme = e.payload.theme === "light" ? "light" : "dark";
      setStoredTheme(next);
      cacheTheme(next);
    });
    return () => {
      active = false;
      unsubPromise.then((u) => u());
    };
  }, []);

  const theme: ResolvedTheme = overrideTheme === "light" ? "light" : overrideTheme === "dark" ? "dark" : storedTheme;
  const isLight = theme === "light";

  useEffect(() => {
    document.documentElement.classList.toggle("theme-light", isLight);
  }, [isLight]);

  return { theme, isLight };
}
