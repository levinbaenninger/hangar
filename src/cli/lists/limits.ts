import { canHaveProfile, itemId, shortName } from "../../shared/domain.ts";
import type { ItemKey, Kind } from "../../shared/domain.ts";

/** Something that only some machines want. */
export interface Limit {
  readonly kind: Kind;
  /** As its list has it. Homebrew's can have their tap in front. */
  readonly name: string;
  /** Which machines, such as "Mac only". */
  readonly only: string;
  /** The only profile that wants it, when that is what decides. */
  readonly profile: string | null;
}

/** Tells apart what is on the lists. A tap in front of a name makes no difference. */
export const listedId = ({ kind, name }: ItemKey) =>
  itemId({ kind, name: canHaveProfile(kind) ? shortName(name) : name });

/** One limit for each thing, by its `listedId`. The last line about it counts. */
export const byListedId = (
  limits: readonly Limit[]
): ReadonlyMap<string, Limit> => {
  const found = new Map<string, Limit>();
  for (const { kind, name, only, profile } of limits) {
    const id = listedId({ kind, name });
    const before = found.get(id)?.profile ?? null;
    found.set(id, { kind, name, only, profile: profile ?? before });
  }
  return found;
};
