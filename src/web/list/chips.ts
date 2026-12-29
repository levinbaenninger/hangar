import { profileTitle } from "../../shared/domain.ts";
import type { OtherApp, TrackedFile } from "../../shared/domain.ts";
import type { Chip } from "../components/filter-bar.tsx";
import { isAway, stateTitles } from "../state/entries.ts";
import type { Entry } from "../state/entries.ts";

const fileChips: Record<TrackedFile["type"], string> = {
  absent: "Not here",
  file: "Files",
  folder: "Folders",
};

export const appChips = {
  movable: "Can move to Homebrew",
  store: "Only in the App Store",
  stuck: "Can't move",
  terminal: "Move in a terminal",
  unknown: "Not in Homebrew",
};

/** Where an app stands that Homebrew did not install. */
export const appChip = ({ cask, isFromStore }: OtherApp) => {
  if (cask === null) {
    return isFromStore ? appChips.store : appChips.unknown;
  }
  if (cask.hurdle !== null) {
    return appChips.stuck;
  }
  return cask.needsTerminal ? appChips.terminal : appChips.movable;
};

/** The words of the chip an entry belongs to, which are its id too. */
export const chipOf = (entry: Entry) => {
  switch (entry.type) {
    case "item": {
      const { profile, state } = entry.item;
      return state === "listed" && profile !== null
        ? profileTitle(profile)
        : stateTitles[state];
    }
    case "file": {
      return isAway(entry) ? stateTitles.away : fileChips[entry.file.type];
    }
    case "other": {
      return appChip(entry.app);
    }
    default: {
      return entry satisfies never;
    }
  }
};

/** The order of the chips. Profiles come after them. */
export const chipOrder = [
  stateTitles.unlisted,
  stateTitles.missing,
  stateTitles.listed,
  stateTitles.ignored,
  stateTitles.included,
  fileChips.file,
  fileChips.folder,
  fileChips.absent,
  stateTitles.away,
  appChips.movable,
  appChips.terminal,
  appChips.stuck,
  appChips.store,
  appChips.unknown,
];

export const toChips = (entries: readonly Entry[]) => {
  const byChip = Map.groupBy(entries, chipOf);
  const profiles = [...byChip.keys()].filter(
    (label) => !chipOrder.includes(label)
  );
  const labels: Record<string, string> = {
    [appChips.movable]: "Can move",
    ...(profiles.length > 0 && { [stateTitles.listed]: "Every machine" }),
  };
  return [...chipOrder, ...profiles.toSorted()].map((label): Chip => ({
    count: byChip.get(label)?.length ?? 0,
    id: label,
    label: labels[label] ?? label,
  }));
};
