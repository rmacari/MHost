export type ThemeMode = "auto" | "light" | "dark";

export const THEME_STORAGE_KEY = "mhost-theme";
export const THEME_CHANGE_EVENT = "mhost-theme-change";

export function normalizeThemeMode(raw: string | null | undefined): ThemeMode {
  if (raw === "dark" || raw === "light" || raw === "auto") return raw;
  return "auto";
}

export function getThemeMode(): ThemeMode {
  if (typeof window === "undefined") return "auto";
  try {
    return normalizeThemeMode(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "auto";
  }
}

export function resolveIsDark(mode: ThemeMode): boolean {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyThemeMode(mode: ThemeMode): void {
  if (typeof window === "undefined") return;
  const clean = normalizeThemeMode(mode);
  const dark = resolveIsDark(clean);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.dataset.themeMode = clean;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, clean);
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
}

export function subscribeSystemTheme(onChange: (mode: ThemeMode, isDark: boolean) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(prefers-color-scheme: dark)");

  const sync = () => {
    const mode = getThemeMode();
    const dark = resolveIsDark(mode);
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.dataset.themeMode = mode;
    onChange(mode, dark);
  };

  const onMediaChange = () => {
    if (getThemeMode() === "auto") {
      sync();
    }
  };

  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_STORAGE_KEY) {
      sync();
    }
  };

  sync();
  mq.addEventListener("change", onMediaChange);
  window.addEventListener(THEME_CHANGE_EVENT, sync);
  window.addEventListener("storage", onStorage);
  return () => {
    mq.removeEventListener("change", onMediaChange);
    window.removeEventListener(THEME_CHANGE_EVENT, sync);
    window.removeEventListener("storage", onStorage);
  };
}
