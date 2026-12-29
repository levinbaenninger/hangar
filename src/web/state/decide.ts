import { useAtomSet, useAtomValue } from "@effect/atom-solid";

import { itemId } from "../../shared/domain.ts";
import type { Item, ItemState, ListLine } from "../../shared/domain.ts";
import { toast } from "../components/ui/toast.tsx";
import {
  decisionsAtom,
  ignoreAtom,
  itemsAtom,
  keepAtom,
  overviewKeys,
  undoAtom,
} from "./state.ts";

export type Choice = "keep" | "ignore";

export const canKeep = (item: Item) => typeof item.keep !== "string";

export const why = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause);

/** Calls run one after the other: starting one would cancel the one before it. */
let queue: Promise<void> = Promise.resolve();
const enqueue = (work: () => Promise<void>) => {
  queue = queue.then(work);
};

const reload = { reactivityKeys: overviewKeys };

export const useDecide = () => {
  const items = useAtomValue(() => itemsAtom);
  const setDecisions = useAtomSet(() => decisionsAtom);
  const keep = useAtomSet(() => keepAtom, { mode: "promise" });
  const ignore = useAtomSet(() => ignoreAtom, { mode: "promise" });
  const undo = useAtomSet(() => undoAtom, { mode: "promise" });

  const mark = (states: readonly (readonly [Item, ItemState])[]) => {
    setDecisions((all) => ({
      ...all,
      ...Object.fromEntries(
        states.map(([item, state]) => [itemId(item), state])
      ),
    }));
  };

  const takeBack = (changed: readonly Item[], lines: readonly ListLine[]) => {
    mark(changed.map((item) => [item, "unlisted"]));
    enqueue(async () => {
      try {
        for (const [index, line] of lines.toReversed().entries()) {
          const isLast = index === lines.length - 1;
          await undo({ payload: line, ...(isLast && reload) });
        }
      } catch (error) {
        toast.error("Could not undo that", { description: why(error) });
      }
    });
  };

  /**
   * Decides about items that belong together. Keeping puts each of them on its
   * list. The ones dot can't install itself are ignored, since they come back
   * with the app they belong to.
   */
  return (title: string, chosen: readonly Item[], choice: Choice) => {
    const kept = choice === "keep" ? chosen.filter(canKeep) : [];
    const keptIds = new Set(kept.map(itemId));
    const names = new Set(
      chosen
        .filter((item) => !keptIds.has(itemId(item)))
        .map((item) => item.name)
    );
    // One ignored name covers everything with that name.
    const ignored = items().filter(
      (item) =>
        item.state === "unlisted" &&
        names.has(item.name) &&
        !keptIds.has(itemId(item))
    );
    const calls = [
      ...kept.map((item) => ({ item, send: keep })),
      ...ignored
        .filter((item) => names.delete(item.name))
        .map((item) => ({ item, send: ignore })),
    ];
    if (calls.length === 0) {
      return;
    }
    mark([
      ...kept.map((item) => [item, "listed"] as const),
      ...ignored.map((item) => [item, "ignored"] as const),
    ]);

    enqueue(async () => {
      const lines: ListLine[] = [];
      const changed = [...kept, ...ignored];
      try {
        for (const [index, { item, send }] of calls.entries()) {
          const isLast = index === calls.length - 1;
          const { kind, name } = item;
          lines.push(
            await send({ payload: { kind, name }, ...(isLast && reload) })
          );
        }
      } catch (error) {
        toast.error(`Could not ${choice} ${title}`, {
          description: why(error),
        });
        takeBack(changed, lines);
        return;
      }
      const isMixed = kept.length > 0 && ignored.length > 0;
      const outcome = isMixed
        ? `: ${kept.length} kept, ${ignored.length} ignored`
        : ` ${choice === "keep" ? "kept" : "ignored"}`;
      toast(`${title}${outcome}`, {
        action: {
          label: "Undo",
          onAction: () => {
            takeBack(changed, lines);
          },
        },
      });
    });
  };
};
