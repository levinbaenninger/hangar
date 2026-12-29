import type { Block, Row } from "../../shared/browse.ts";
import { isForOthers } from "../../shared/domain.ts";
import type { ItemState } from "../../shared/domain.ts";
import { firstSentence } from "../../shared/groups.ts";
import { date } from "../format.ts";
import { entryName, isAway, stateTitles } from "../state/entries.ts";
import type { Entry } from "../state/entries.ts";
import { appChip } from "./chips.ts";

/** An entry with what it can be grouped and found by. */
export type ListRow = Row & { readonly entry: Entry };

/** What stands beside the name: what it does, or when it changed. */
export const aboutEntry = (entry: Entry) => {
  if (entry.type === "item") {
    return firstSentence(entry.item.about) || entry.item.note;
  }
  if (entry.type === "file") {
    const { changedAt, type } = entry.file;
    if (isAway(entry)) {
      return "";
    }
    const kind = type === "folder" ? "Folder" : "Not on this machine";
    return changedAt === null ? kind : date.format(changedAt);
  }
  const { cask } = entry.app;
  return cask?.hurdle ?? firstSentence(cask?.about ?? "");
};

const marked = new Set<ItemState>(["ignored", "missing", "unlisted"]);

/** The state of an item, unless there is nothing to do about it. */
export const markOf = (entry: Entry) =>
  entry.type === "item" && marked.has(entry.item.state)
    ? stateTitles[entry.item.state]
    : undefined;

/** Which machines it is for, where this is not already plain. */
export const machinesOf = (entry: Entry) => {
  if (entry.type === "file") {
    return entry.file.only;
  }
  return entry.type === "item" &&
    (isForOthers(entry.item.state) || entry.item.profile !== null)
    ? entry.item.only
    : "";
};

const originOf = (entry: Entry) => {
  switch (entry.type) {
    case "item": {
      return entry.item.origin;
    }
    case "file": {
      return entry.file.origin;
    }
    case "other": {
      return appChip(entry.app);
    }
    default: {
      return entry satisfies never;
    }
  }
};

export const toRow = (entry: Entry): ListRow => ({
  entry,
  origin: originOf(entry),
  title: entryName(entry),
  words:
    entry.type === "item"
      ? `${entry.item.name} ${entry.item.about} ${entry.item.note} ${entry.item.only}`
      : aboutEntry(entry),
});

/** A long group that needs nothing from anybody starts out closed. */
export const startsClosed = (block: Block<ListRow>) =>
  block.rows.length > 12 &&
  block.rows.every(
    ({ entry }) => entry.type === "item" && entry.item.state === "included"
  );
