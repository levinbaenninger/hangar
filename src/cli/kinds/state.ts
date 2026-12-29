import type { Item, ItemState, Kind } from "../../shared/domain.ts";
import type { Found, Notes } from "./kind.ts";

/** What decides about the state of a thing. */
interface Facts extends Found {
  readonly hosts: Notes;
  readonly ignored: Notes;
  /** Whether only some machines want it. */
  readonly isLimited: boolean;
}

export const stateOf = (
  name: string,
  { hosts, ignored, installed, isLimited, wanted }: Facts
): ItemState => {
  if (name in wanted) {
    return name in installed ? "listed" : "missing";
  }
  if (isLimited) {
    return name in installed ? "elsewhere" : "away";
  }
  if (name in hosts) {
    return "included";
  }
  return name in ignored ? "ignored" : "unlisted";
};

export const removalOf = (
  kind: Kind,
  state: ItemState,
  source: string
): Item["remove"] => {
  if (state === "missing") {
    return "unlist";
  }
  if (state === "away") {
    return null;
  }
  // Without a source another app put the skill there, and would put it back.
  const isForeign = kind === "skill" && source === "" && state !== "listed";
  return state === "included" || isForeign ? null : "uninstall";
};
