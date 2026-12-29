import { Atom } from "effect/reactivity";

import type { Overview } from "../../shared/domain.ts";
import { toGroups } from "../../shared/groups.ts";
import { HangarClient } from "./client.ts";
import { pageOf, toEntries } from "./entries.ts";
import type { Decisions, Entry } from "./entries.ts";
import type { Page } from "./pages.ts";
import { latest } from "./results.ts";

/** Calls that change what is on this machine name these keys, so it is loaded again. */
export const overviewKeys = ["overview"];

/** Counts how often the user came back to this page. */
const returnsAtom = Atom.readable((get) => {
  let count = 0;
  const update = () => {
    count += 1;
    get.setSelf(count);
  };
  addEventListener("focus", update);
  get.addFinalizer(() => {
    removeEventListener("focus", update);
  });
  return count;
});

export const overviewAtom = HangarClient.query("Overview", undefined, {
  reactivityKeys: overviewKeys,
}).pipe(
  // An agent or a terminal may have changed something in the meantime.
  Atom.makeRefreshOnSignal(returnsAtom),
  Atom.keepAlive
);

export const iconsAtom = Atom.map(
  HangarClient.query("Icons", undefined, { reactivityKeys: overviewKeys }).pipe(
    Atom.makeRefreshOnSignal(returnsAtom),
    Atom.keepAlive
  ),
  (result): Readonly<Record<string, string>> => latest(result) ?? {}
);

/** Decisions show at once, before the new overview arrives. */
export const decisionsAtom = Atom.make<Decisions>({}).pipe(Atom.keepAlive);

export const entriesAtom = Atom.make((get): readonly Entry[] => {
  const overview = latest(get(overviewAtom));
  return overview ? toEntries(overview, get(decisionsAtom)) : [];
});

export const itemsAtom = Atom.map(entriesAtom, (entries) =>
  entries.flatMap((entry) => (entry.type === "item" ? [entry.item] : []))
);
export const profilesAtom = Atom.map(
  overviewAtom,
  (result): Overview["profiles"] =>
    latest(result)?.profiles ?? { all: [], here: [] }
);
export const groupsAtom = Atom.map(itemsAtom, toGroups);
export const missingAtom = Atom.map(itemsAtom, (items) =>
  items.filter((item) => item.state === "missing")
);

export const pageEntriesAtom = Atom.family((page: Page) =>
  Atom.map(entriesAtom, (entries) =>
    entries.filter((entry) => pageOf(entry) === page)
  )
);
