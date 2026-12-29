import { itemId } from "../../shared/domain.ts";
import type { Item } from "../../shared/domain.ts";

export type Choice = "keep" | "ignore";

/** Whether Hangar can install it itself, so it can stand on a list. */
export const canKeep = (item: Item) => typeof item.keep !== "string";

/** What Keep does when it can't keep all of them. */
export const keepHint = (items: readonly Item[]) => {
  const kept = items.filter(canKeep).length;
  const others = items.length - kept;
  return others === 0
    ? undefined
    : `Keeps ${kept}, ignores the ${others} that come with an app`;
};

/**
 * What a choice does to items that belong together. Keeping puts each of them on
 * its list. The ones Hangar can't install itself are ignored, since they come back
 * with the app they belong to.
 */
export const sortByChoice = (
  all: readonly Item[],
  chosen: readonly Item[],
  choice: Choice
) => {
  const kept = choice === "keep" ? chosen.filter(canKeep) : [];
  const keptIds = new Set(kept.map(itemId));
  const names = new Set(
    chosen.filter((item) => !keptIds.has(itemId(item))).map(({ name }) => name)
  );
  // One ignored name covers everything with that name.
  const ignored = all.filter(
    (item) =>
      item.state === "unlisted" &&
      names.has(item.name) &&
      !keptIds.has(itemId(item))
  );
  return { ignored, kept };
};
