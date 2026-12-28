import { useAtomSet, useAtomValue } from "@effect/atom-solid";

import type { ItemState, ListLine } from "../shared/domain.ts";
import { toast } from "./components/ui/toast.tsx";
import {
  clickedAtom,
  decisionsAtom,
  entriesAtom,
  ignoreAtom,
  keepAtom,
  overviewKeys,
  undoAtom,
  visibleAtom,
} from "./state.ts";
import type { Entry } from "./state.ts";

export type ItemEntry = Extract<Entry, { readonly type: "item" }>;
export type Choice = "keep" | "ignore";

const isUnlisted = (entry: Entry): entry is ItemEntry =>
  entry.type === "item" && entry.item.state === "unlisted";

const count = (entries: readonly ItemEntry[]) =>
  entries.length === 1
    ? (entries[0]?.item.name ?? "")
    : `${entries.length} items`;

const why = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause);

/** Calls run one after the other: starting one would cancel the one before it. */
let queue: Promise<void> = Promise.resolve();
const enqueue = (work: () => Promise<void>) => {
  queue = queue.then(work);
};

export const useDecide = () => {
  const entries = useAtomValue(() => entriesAtom);
  const visible = useAtomValue(() => visibleAtom);
  const click = useAtomSet(() => clickedAtom);
  const setDecisions = useAtomSet(() => decisionsAtom);
  const keep = useAtomSet(() => keepAtom, { mode: "promise" });
  const ignore = useAtomSet(() => ignoreAtom, { mode: "promise" });
  const undo = useAtomSet(() => undoAtom, { mode: "promise" });

  const mark = (changed: readonly ItemEntry[], state: ItemState) => {
    setDecisions((all) => ({
      ...all,
      ...Object.fromEntries(changed.map((entry) => [entry.id, state])),
    }));
  };

  const takeBack = (
    changed: readonly ItemEntry[],
    lines: readonly ListLine[]
  ) => {
    mark(changed, "unlisted");
    click(changed[0]?.id);
    enqueue(async () => {
      try {
        for (const [index, line] of lines.entries()) {
          const last = index === lines.length - 1;
          await undo({
            payload: line,
            ...(last && { reactivityKeys: overviewKeys }),
          });
        }
      } catch (error) {
        toast.error("Could not undo that", { description: why(error) });
      }
    });
  };

  /** Puts entries on their list, or ignores them, and moves on to the next one. */
  return (chosen: readonly ItemEntry[], choice: Choice) => {
    const names = new Set(chosen.map((entry) => entry.item.name));
    // One ignored name covers everything with that name, such as an app and its skill.
    const covered =
      choice === "ignore"
        ? entries().filter(
            (entry) => isUnlisted(entry) && names.has(entry.item.name)
          )
        : chosen;
    const changed = covered.filter(isUnlisted);
    const calls =
      choice === "ignore"
        ? changed.filter((entry) => names.delete(entry.item.name))
        : changed;
    if (calls.length === 0) {
      return;
    }

    const gone = new Set(changed.map((entry) => entry.id));
    const at = visible().findIndex((entry) => gone.has(entry.id));
    const rest = (entry: Entry) => !gone.has(entry.id);
    const next =
      visible().slice(at).find(rest) ?? visible().slice(0, at).findLast(rest);
    click(next?.id);
    mark(changed, choice === "keep" ? "listed" : "ignored");

    enqueue(async () => {
      const send = choice === "keep" ? keep : ignore;
      const lines: ListLine[] = [];
      try {
        for (const [index, entry] of calls.entries()) {
          const last = index === calls.length - 1;
          const { kind, name } = entry.item;
          lines.push(
            await send({
              payload: { kind, name },
              ...(last && { reactivityKeys: overviewKeys }),
            })
          );
        }
      } catch (error) {
        const failed = calls.slice(lines.length);
        const failedNames = new Set(failed.map((entry) => entry.item.name));
        mark(
          changed.filter((entry) => failedNames.has(entry.item.name)),
          "unlisted"
        );
        toast.error(`Could not ${choice} ${count(failed)}`, {
          description: why(error),
        });
      }
      if (lines.length > 0) {
        const done = calls.slice(0, lines.length);
        const doneNames = new Set(done.map((entry) => entry.item.name));
        const back = changed.filter((entry) => doneNames.has(entry.item.name));
        toast(
          `${count(done)} ${choice === "keep" ? "on the list" : "ignored"}`,
          {
            action: {
              label: "Undo",
              onAction: () => {
                takeBack(back, lines);
              },
            },
          }
        );
      }
    });
  };
};
