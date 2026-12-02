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
export const storage = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    const onStorage = () => listener();
    window.addEventListener("storage", onStorage);
    return () => { listeners.delete(listener); window.removeEventListener("storage", onStorage); };
  },
  get(key: string) {
    return typeof window === "undefined" ? null : window.localStorage.getItem(key);
  },
  set(key: string, value: string) {
    window.localStorage.setItem(key, value);
    listeners.forEach((l) => l());
  },
};
