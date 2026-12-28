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

export const isDark = () => isDarkWith(theme(), isSystemDark());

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

/** Before the first paint, so a dark page never flashes white. */
export const startTheme = () => {
  let current: Theme = stored ?? "system";
  paint(current);
  systemDark.addEventListener("change", () => {
    current = theme();
    setSystemDark(systemDark.matches);
    paint(current);
  });
};

export { theme };
