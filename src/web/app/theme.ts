import { createSignal } from "solid-js";

import { readSetting, writeSetting } from "./settings.ts";

export type Theme = "light" | "dark" | "system";

const themes: readonly Theme[] = ["light", "dark", "system"];
const systemDark = matchMedia("(prefers-color-scheme: dark)");

const stored = themes.find((name) => readSetting("theme") === name);

const [theme, setSignal] = createSignal<Theme>(stored ?? "system");
const [isSystemDark, setSystemDark] = createSignal(systemDark.matches);

const isDarkWith = (chosen: Theme, system: boolean) =>
  chosen === "system" ? system : chosen === "dark";

const isDark = () => isDarkWith(theme(), isSystemDark());

const paint = (chosen: Theme) => {
  document.documentElement.classList.toggle(
    "dark",
    isDarkWith(chosen, systemDark.matches)
  );
};

export const setTheme = (next: Theme) => {
  writeSetting("theme", next);
  setSignal(next);
  paint(next);
};

/** The other of light and dark, as the page offers it. */
export const otherTheme = () =>
  isDark()
    ? ({ icon: "sun", name: "light", title: "Light theme" } as const)
    : ({ icon: "moon", name: "dark", title: "Dark theme" } as const);

/** Before the first paint, so a dark page never flashes white. */
export const startTheme = () => {
  paint(stored ?? "system");
  systemDark.addEventListener("change", () => {
    setSystemDark(systemDark.matches);
    paint(theme());
  });
};

export { theme };
