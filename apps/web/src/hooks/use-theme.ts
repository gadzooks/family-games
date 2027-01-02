import { useSyncExternalStore } from "react";
import { savedTheme, saveTheme, type Theme } from "../storage";

// Light or dark, for the whole app. The theme is a data-theme attribute on <html>, and
// index.css gives the colour tokens their dark values under it. index.html sets it before
// first paint; this keeps it in step when the switch is flipped.
const listeners = new Set<() => void>();

/** The browser's own bars (address bar, status bar) match the page's background. */
const BAR_COLOR: Record<Theme, string> = { dark: "#1d1a17", light: "#fbf6ec" };

function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BAR_COLOR[theme]);
}

export function setTheme(theme: Theme): void {
  saveTheme(theme);
  applyTheme(theme);
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useTheme = () => useSyncExternalStore(subscribe, savedTheme);
