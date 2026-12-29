import type { Effect } from "effect";

import type { Item, ListLine } from "../../shared/domain.ts";
import type { Command } from "../system/shell.ts";
import type { Unreadable } from "../system/unreadable.ts";

/** Name -> what to say about it, such as its source or version. */
export type Notes = Readonly<Record<string, string>>;

export const withoutNotes = (names: Iterable<string>): Notes =>
  Object.fromEntries([...names].map((name) => [name, ""]));

/** What this machine should have, and what it has. */
export interface Found {
  readonly installed: Notes;
  readonly wanted: Notes;
}

interface Relations {
  /** Name -> the app or plugin that brought it, for what nobody chose. */
  readonly hosts?: Notes;
  /** Name -> a repo or a heading it stands under. */
  readonly origins?: Notes;
  /** Items to show after the others, which ask for no decision. */
  readonly extras?: readonly Item[];
}

/**
 * All that is special about one kind of thing. To add a kind, write one of
 * these, name it in kinds.ts and shared/domain.ts, give it a table in
 * lists/lists.ts, and add the step to setup.ts that installs it.
 */
export interface KindRules {
  readonly find: Effect.Effect<Found, Unreadable>;
  /**
   * The names that are here, also when their setup is incomplete. Left out when
   * `find` says it all.
   */
  readonly present?: Effect.Effect<readonly string[], Unreadable>;
  /** The line that puts it on its list, or why Hangar can't write one. */
  readonly keepLine: (
    name: string
  ) => Effect.Effect<ListLine | string, Unreadable>;
  /** What things belong with, given what is installed. */
  readonly relate?: (installed: Notes) => Effect.Effect<Relations, Unreadable>;
  /** Adds what can take a while to find out, such as a description. */
  readonly describe?: Effect.Effect<
    (item: Item) => Effect.Effect<Item>,
    Unreadable
  >;
  /** The commands that uninstall these. They leave the list alone. */
  readonly uninstall: (
    names: readonly string[]
  ) => Effect.Effect<readonly Command[], Unreadable>;
}
