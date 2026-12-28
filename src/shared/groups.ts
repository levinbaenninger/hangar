import type { Item, Kind } from "./domain.ts";

export const singular: Record<Kind, string> = {
  app: "App",
  mcp: "MCP server",
  npm: "npm tool",
  plugin: "Claude plugin",
  skill: "Skill",
  tool: "Tool",
};

/** Items that belong together, so they need one decision. */
export interface Group {
  readonly id: string;
  readonly items: readonly Item[];
  readonly title: string;
  readonly about: string;
}

const shortName = (name: string) => name.slice(name.lastIndexOf("/") + 1);
const withoutVersion = (name: string) => name.replace(/@[\d.]+$/u, "");

/**
 * - `dotnet@8` and `dotnet@9` are one tool
 * - `plannotator-review` belongs to the skill `plannotator`
 * - the app Hex and its skill have the same name
 */
const groupName = (item: Item, skills: readonly string[]) => {
  if (item.kind === "tool") {
    return withoutVersion(shortName(item.name));
  }
  if (item.kind === "skill") {
    const parent = skills.find((name) => item.name.startsWith(`${name}-`));
    return parent ?? item.name;
  }
  return item.name;
};

/** `Skill`, `8 skills`, or `App and skill`. */
const describeKinds = (items: readonly Item[]) => {
  const kinds = [...Map.groupBy(items, (item) => item.kind)];
  const parts = kinds.map(([kind, { length }]) =>
    length === 1 ? singular[kind] : `${length} ${lower(singular[kind])}s`
  );
  return parts
    .map((part, index) => (index === 0 ? part : lower(part)))
    .join(" and ");
};

const lower = (text: string) =>
  /^(?:MCP|npm|Claude|\d)/u.test(text) ? text : text.toLowerCase();

/** The first sentence: skills describe themselves to agents, at length. */
export const firstSentence = (text: string) =>
  /^.*?[.!?](?=\s|$)/su.exec(text)?.[0].replace(/\.$/u, "") ?? text;

const titleOf = (name: string, items: readonly Item[]) => {
  const app = items.find((item) => item.kind === "app");
  if (app) {
    return app.title;
  }
  return items.length < 3 ? items.map((item) => item.title).join(", ") : name;
};

/** What to know before deciding, or what the group does. */
const aboutOf = (
  name: string,
  items: readonly Item[],
  listed: ReadonlySet<string>
) => {
  if (name === "nvm") {
    return "Vite+ already manages Node here";
  }
  const isOldVersion = items.every((item) => /@[\d.]+$/u.test(item.name));
  if (isOldVersion && listed.has(name)) {
    return `${name} is on your list already`;
  }
  const kept = items.filter((item) => typeof item.keep !== "string").length;
  if (items.length > 2 && kept > 0 && kept < items.length) {
    return `Keep lists the ${kept} that dot can install and ignores the other ${items.length - kept}`;
  }
  return firstSentence(items.find((item) => item.about !== "")?.about ?? "");
};

export const toGroups = (all: readonly Item[]): readonly Group[] => {
  const waiting = all.filter((item) => item.state === "unlisted");
  const listed = new Set(
    all.filter((item) => item.state === "listed").map((item) => item.name)
  );
  const skills = waiting
    .filter((item) => item.kind === "skill")
    .map((item) => item.name);
  return [...Map.groupBy(waiting, (item) => groupName(item, skills))].map(
    ([name, items]) => {
      const about = aboutOf(name, items, listed);
      const kinds = describeKinds(items);
      return {
        about: about === "" ? kinds : `${kinds}. ${about}`,
        id: `group ${name}`,
        items,
        title: titleOf(name, items),
      };
    }
  );
};
