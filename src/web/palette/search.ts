import { singular } from "../../shared/groups.ts";
import type { IconName } from "../components/icons.tsx";
import { entryName, pageOf } from "../state/entries.ts";
import type { Entry } from "../state/entries.ts";
import { pageTitles } from "../state/pages.ts";

/** Something the palette offers. */
export interface Action {
  readonly id: string;
  readonly icon: IconName;
  readonly title: string;
  readonly note?: string;
  /** Other words people may type for it. */
  readonly words?: string;
  readonly run: () => void;
}

/** Finds an entry by its name, or by what it is about. */
export const toAction = (entry: Entry, run: () => void): Action => ({
  icon: pageOf(entry),
  id: entry.id,
  note:
    entry.type === "item"
      ? singular[entry.item.kind]
      : pageTitles[pageOf(entry)],
  run,
  title: entryName(entry),
  words: entry.type === "item" ? `${entry.item.name} ${entry.item.about}` : "",
});

/** Names that start with the text come first, then other matches. */
export const search = (actions: readonly Action[], text: string) => {
  const query = text.trim().toLowerCase();
  const rank = ({ title, words = "" }: Action) => {
    const name = title.toLowerCase();
    if (name.startsWith(query)) {
      return 0;
    }
    if (name.includes(query)) {
      return 1;
    }
    return words.toLowerCase().includes(query) ? 2 : 3;
  };
  return actions
    .filter((action) => rank(action) < 3)
    .toSorted((a, b) => rank(a) - rank(b));
};
