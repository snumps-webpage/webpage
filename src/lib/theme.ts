/**
 * Theme management logic for Svelte 5.
 */
import { browser } from "$app/environment";

export type Theme = "light" | "dark" | "system";

function isTheme(value: string | null): value is Theme {
  return value === "light" || value === "dark" || value === "system";
}

export function getInitialTheme(): Theme {
  if (!browser) return "system";
  try {
    const saved = localStorage.getItem("theme");
    return isTheme(saved) ? saved : "system";
  } catch {
    return "system";
  }
}

export function applyTheme(theme: Theme) {
  if (!browser) return;

  const root = document.documentElement;
  const isDark =
    theme === "dark" ||
    (theme === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);

  if (isDark) {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }

  try {
    if (theme !== "system") {
      localStorage.setItem("theme", theme);
    } else {
      localStorage.removeItem("theme");
    }
  } catch {
    // Storage may be disabled (private browsing / strict sandbox).
  }
}

/** Keeps `"system"` synced when OS appearance changes. Returns cleanup fn. */
export function watchSystemTheme(getTheme: () => Theme): () => void {
  if (!browser || typeof window.matchMedia !== "function") return () => {};
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onChange = () => {
    if (getTheme() === "system") applyTheme("system");
  };
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
