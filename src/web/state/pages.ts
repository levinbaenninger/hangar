import { kindTitles } from "../../shared/domain.ts";
import type { Kind } from "../../shared/domain.ts";

/** The pages in the sidebar. A kind is the list of that kind. */
export const pages = [
  "today",
  "machines",
  "files",
  "app",
  "tool",
  "skill",
  "plugin",
  "mcp",
  "npm",
  "other",
] as const satisfies readonly (
  | Kind
  | "today"
  | "machines"
  | "files"
  | "other"
)[];
export type Page = (typeof pages)[number];

export const pageTitles: Record<Page, string> = {
  ...kindTitles,
  files: "Files",
  machines: "Machines",
  other: "Other apps",
  today: "Today",
};

export const pagePaths: Record<Page, string> = {
  app: "/apps",
  files: "/files",
  machines: "/machines",
  mcp: "/mcp",
  npm: "/npm",
  other: "/other-apps",
  plugin: "/plugins",
  skill: "/skills",
  today: "/",
  tool: "/tools",
};

/** The lists of what is on this machine. */
export const installedPages: readonly Page[] = pages.slice(3);
