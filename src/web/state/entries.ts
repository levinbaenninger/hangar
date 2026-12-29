import { isForOthers, itemId } from "../../shared/domain.ts";
import type {
  Item,
  ItemState,
  OtherApp,
  Overview,
  TrackedFile,
} from "../../shared/domain.ts";
import type { Page } from "./pages.ts";

/** Anything a list can show and the side panel can explain. */
export type Entry =
  | { readonly type: "item"; readonly id: string; readonly item: Item }
  | { readonly type: "file"; readonly id: string; readonly file: TrackedFile }
  | { readonly type: "other"; readonly id: string; readonly app: OtherApp };

export const entryName = (entry: Entry) => {
  switch (entry.type) {
    case "item": {
      return entry.item.title;
    }
    case "file": {
      return entry.file.path;
    }
    case "other": {
      return entry.app.name;
    }
    default: {
      return entry satisfies never;
    }
  }
};

/** Whether an entry is only there to say that other machines have it. */
export const isAway = (entry: Entry) =>
  entry.type === "item"
    ? entry.item.state === "away"
    : entry.type === "file" && entry.file.only !== "";

/** The page that lists an entry. */
export const pageOf = (entry: Entry): Page => {
  if (entry.type === "item") {
    return entry.item.kind;
  }
  return entry.type === "file" ? "files" : "other";
};

const isType = <T extends Entry["type"]>(
  entry: Entry,
  type: T
): entry is Extract<Entry, { readonly type: T }> => entry.type === type;

/** The entry when it is of this type, for narrowing in a view. */
export const ifType = <T extends Entry["type"]>(
  entry: Entry,
  type: T
): Extract<Entry, { readonly type: T }> | undefined =>
  isType(entry, type) ? entry : undefined;

const notHere = "Not for this machine";

export const stateTitles: Record<ItemState, string> = {
  away: notHere,
  elsewhere: notHere,
  ignored: "Ignored",
  included: "Included",
  listed: "On your list",
  missing: "Missing",
  unlisted: "Undecided",
};

/** What the user decided about items, by their id. */
export type Decisions = Readonly<Record<string, ItemState>>;

export const toEntries = (
  overview: Overview,
  decisions: Decisions
): readonly Entry[] => [
  ...overview.sections.flatMap((section) =>
    section.items.map((item): Entry => {
      const id = itemId(item);
      // Only a kept item gets a profile, so that decision is old news.
      const state = isForOthers(item.state)
        ? item.state
        : (decisions[id] ?? item.state);
      return { id, item: { ...item, state }, type: "item" };
    })
  ),
  ...overview.otherApps.map((app): Entry => ({
    app,
    id: `other ${app.name}`,
    type: "other",
  })),
  ...overview.files.map((file): Entry => ({
    file,
    id: `file ${file.path}`,
    type: "file",
  })),
];
