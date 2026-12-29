import { canHaveProfile, isForOthers } from "../../shared/domain.ts";
import type {
  Item,
  OtherApp,
  Readable,
  TrackedFile,
} from "../../shared/domain.ts";
import { singular } from "../../shared/groups.ts";
import { dateAndTime, hostOf } from "../format.ts";
import { stateTitles } from "../state/entries.ts";
import type { Entry } from "../state/entries.ts";

export interface Fact {
  readonly label: string;
  readonly text: string;
  readonly link?: string;
}

/** Says a little more than a list, which has less room. */
const statusOf = ({ state }: Item) => {
  if (state === "included") {
    return "Needs no list";
  }
  return state === "missing" ? "Missing here" : stateTitles[state];
};

/** What the note of an item is about. Apps and tools have none. */
const noteLabel = ({ kind, state }: Item) => {
  if (state === "ignored" || state === "included") {
    return "Reason";
  }
  if (kind === "mcp") {
    return "Runs";
  }
  return kind === "npm" && state === "unlisted" ? "Version" : "Source";
};

const isOnList = ({ state }: Item) =>
  state === "listed" || state === "missing" || isForOthers(state);

export const itemFacts = (item: Item): readonly Fact[] => [
  // The buttons say that it is undecided.
  ...(item.state === "unlisted"
    ? []
    : [{ label: "Status", text: statusOf(item) }]),
  ...(item.only === "" ? [] : [{ label: "Machines", text: item.only }]),
  ...(typeof item.keep !== "string" && isOnList(item)
    ? [{ label: "List", text: item.keep.file }]
    : []),
  ...(item.name.toLowerCase() === item.title.toLowerCase()
    ? []
    : [{ label: "Package", text: item.name }]),
  ...(item.note === "" ? [] : [{ label: noteLabel(item), text: item.note }]),
  ...(item.homepage === null
    ? []
    : [{ label: "Website", link: item.homepage, text: hostOf(item.homepage) }]),
];

export const appFacts = ({ cask, isFromStore }: OtherApp): readonly Fact[] => [
  { label: "Source", text: isFromStore ? "App Store" : "Downloaded" },
  ...(cask
    ? [
        { label: "Homebrew", text: cask.name },
        { label: "Website", link: cask.homepage, text: hostOf(cask.homepage) },
      ]
    : [{ label: "Homebrew", text: "Not found" }]),
];

/** Whether the user can say which machines it is for. */
export const canChooseMachines = (item: Item) =>
  canHaveProfile(item.kind) &&
  isOnList(item) &&
  // Its condition is another one, which only the Brewfile can change.
  (item.profile !== null || !isForOthers(item.state));

/** What to show the text of, without saying which file of it. */
export type Target = Omit<Readable, "path">;

/** Skills and plugins that are here can be looked into, MCP servers always. */
export const readable = ({ kind, name, state }: Item): Target | undefined =>
  kind === "mcp" ||
  ((kind === "skill" || kind === "plugin") &&
    state !== "missing" &&
    state !== "away")
    ? { name, type: kind }
    : undefined;

const fileKinds: Record<TrackedFile["type"], string> = {
  absent: "Tracked, but not on this machine",
  file: "Tracked file",
  folder: "Tracked folder",
};

/** What kind of thing it is, below its name. */
export const subtitle = (entry: Entry) => {
  if (entry.type === "item") {
    return singular[entry.item.kind];
  }
  if (entry.type === "other") {
    return "App";
  }
  const { changedAt, only, type } = entry.file;
  return changedAt === null
    ? only || fileKinds[type]
    : `Changed ${dateAndTime.format(changedAt)}`;
};

/** Text needs more room than facts. */
export const hasContents = (entry: Entry | undefined) =>
  entry?.type === "file" ||
  (entry?.type === "item" && readable(entry.item) !== undefined);
