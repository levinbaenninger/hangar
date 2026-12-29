import { shortName } from "../../shared/domain.ts";
import type { Item, OtherApp, Task } from "../../shared/domain.ts";
import { singular } from "../../shared/groups.ts";

/** A task with the words the dialog needs for it. */
export interface Plan {
  readonly task: Task;
  /** Left out when it needs no question. */
  readonly ask?: {
    readonly action: string;
    readonly text: string;
    readonly title: string;
  };
  readonly doing: string;
  readonly done: string;
  readonly failed: string;
  /** What it is about, when the title only counts them. */
  readonly names: readonly string[];
  /** Does the same in a terminal, where it can ask for a password. */
  readonly terminal: string | null;
}

const count = (items: readonly Item[], subject?: string) => {
  const [first] = items;
  if (items.length === 1 && first) {
    return first.title;
  }
  const isOneKind = items.every((item) => item.kind === first?.kind);
  const noun = isOneKind && first ? singular[first.kind] : "item";
  const lower = /^(?:MCP|Claude)/u.test(noun) ? noun : noun.toLowerCase();
  return `${items.length} ${lower}s${subject === undefined ? "" : ` from ${subject}`}`;
};

export const installPlan: Plan = {
  doing: "Installing what's missing",
  done: "Everything on your list is installed",
  failed: "Could not install everything",
  names: [],
  task: { _tag: "Install" },
  terminal: "dot apply",
};

const listNote = (items: readonly Item[]) => {
  if (
    items.some((item) => item.state === "listed" || item.state === "missing")
  ) {
    return items.length === 1
      ? "It also comes off your list."
      : "They also come off your list.";
  }
  return "";
};

const kindNote = (items: readonly Item[]) => {
  if (items.some((item) => item.kind === "app")) {
    return "Documents and settings stay.";
  }
  const isInPlugin = items.some((item) =>
    item.note.includes("Claude Code has the plugin")
  );
  if (!isInPlugin) {
    return "";
  }
  return items.length === 1
    ? "Claude Code keeps its copy, from the plugin."
    : "Claude Code keeps those that its plugin has too.";
};

/** Uninstalls, or takes off the list what isn't here anyway. */
export const removePlan = (chosen: readonly Item[], from?: string): Plan => {
  const items = chosen.filter((item) => item.remove !== null);
  const subject = count(items, from);
  const [only] = items;
  const shared = {
    names: items.length === 1 ? [] : items.map((item) => item.title),
    task: {
      _tag: "Remove",
      items: items.map(({ kind, name }) => ({ kind, name })),
    },
    terminal:
      items.length === 1 && only ? `dot remove ${shortName(only.name)}` : null,
  } as const;
  if (items.every((item) => item.remove === "unlist")) {
    return {
      ...shared,
      ask: {
        action: "Take off the list",
        text: "Your machines won't install it any more.",
        title: `Take ${subject} off your list?`,
      },
      doing: `Taking ${subject} off your list`,
      done: `${subject}: off your list`,
      failed: `Could not take ${subject} off your list`,
    };
  }
  return {
    ...shared,
    ask: {
      action: "Uninstall",
      text: [listNote(items), kindNote(items)].filter(Boolean).join(" "),
      title: `Uninstall ${subject}?`,
    },
    doing: `Uninstalling ${subject}`,
    done: `${subject} uninstalled`,
    failed: `Could not uninstall ${subject}`,
  };
};

/** The name as one word for a shell, whatever is in it. */
const quoted = (name: string) =>
  /^[\w.-]+$/u.test(name)
    ? name
    : `'${name.replaceAll("'", String.raw`'\''`)}'`;

export const moveCommand = (app: string) => `dot move ${quoted(app)}`;

const moveNote = (apps: readonly OtherApp[]) => {
  const changed = apps.filter(({ cask }) => cask?.way === "replace");
  const [only] = changed;
  if (!only) {
    return "The app and its data stay as they are. Homebrew only takes over, which means downloading it once. It goes on your list too.";
  }
  const what =
    apps.length === 1
      ? (only.cask?.change ?? "")
      : `Gets a newer version: ${changed.map(({ name }) => name).join(", ")}.`;
  return `${what} Documents and settings stay. It goes on your list too.`;
};

export const movePlan = (others: readonly OtherApp[]): Plan => {
  const apps = others.map(({ name }) => name);
  const subject = apps.length === 1 ? (apps[0] ?? "") : `${apps.length} apps`;
  return {
    ask: {
      action: "Move",
      text: moveNote(others),
      title: `Move ${subject} to Homebrew?`,
    },
    doing: `Moving ${subject} to Homebrew`,
    done: `${subject}: now in Homebrew`,
    failed: `Could not move ${subject}`,
    names: apps.length === 1 ? [] : apps,
    task: { _tag: "Move", apps },
    terminal: apps.map(moveCommand).join("; "),
  };
};
