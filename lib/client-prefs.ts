/** Browser-side preferences: cookies the server reads (theme, definition) and flags kept in localStorage. */

export function setCookie(name: string, value: string) {
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
}

export function applyTheme(theme: "dark" | "light") {
  document.documentElement.dataset.theme = theme;
  setCookie("pulse_theme", theme);
}

/* A tiny localStorage store for useSyncExternalStore: components re-read a key when it changes. */
const listeners = new Set<() => void>();
const memory = new Map<string, string>();
export const storage = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    const onStorage = () => listener();
    window.addEventListener("storage", onStorage);
    return () => { listeners.delete(listener); window.removeEventListener("storage", onStorage); };
  },
  /* localStorage can throw (private mode, storage off): then the value lives in memory for this visit only */
  get(key: string) {
    if (typeof window === "undefined") return null;
    try { return window.localStorage.getItem(key); } catch { return memory.get(key) ?? null; }
  },
  set(key: string, value: string) {
    try { window.localStorage.setItem(key, value); } catch { memory.set(key, value); }
    listeners.forEach((l) => l());
  },
};
