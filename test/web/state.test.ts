import { describe, expect, it } from "@effect/vitest";

import { ListLine } from "../../src/shared/domain.ts";
import type { ItemState } from "../../src/shared/domain.ts";
import { keepHint, sortByChoice } from "../../src/web/state/choices.ts";
import { toEntries } from "../../src/web/state/entries.ts";
import { item, overview } from "./items.ts";

const line = new ListLine({ file: "Brewfile", line: 'brew "jq"' });

const shown = (known: ItemState, decided: ItemState) =>
  toEntries(overview([item({ kind: "tool", name: "jq", state: known })]), {
    "tool jq": decided,
  }).map((entry) => entry.type === "item" && entry.item.state);

describe("a decision shows before the server knows about it", () => {
  it("covers what the server still says", () => {
    expect(shown("unlisted", "listed")).toStrictEqual(["listed"]);
    expect(shown("listed", "unlisted")).toStrictEqual(["unlisted"]);
  });

  it("does not hide what happened later", () => {
    expect(shown("missing", "listed")).toStrictEqual(["missing"]);
    expect(shown("elsewhere", "listed")).toStrictEqual(["elsewhere"]);
  });
});

describe("keeping a group", () => {
  const app = item({ keep: line, kind: "app", name: "hex" });
  const skill = item({ keep: "Comes with an app", kind: "skill", name: "hex" });
  const other = item({ keep: "Comes with an app", kind: "skill", name: "rex" });

  it("ignores what Hangar can't install itself, and says so", () => {
    expect(sortByChoice([app, other], [app, other], "keep")).toStrictEqual({
      ignored: [other],
      kept: [app],
    });
    expect(keepHint([app, other])).toBe(
      "Keeps 1, ignores the 1 that come with an app"
    );
    expect(keepHint([app])).toBeUndefined();
  });

  it("ignores everything of the same name at once", () => {
    expect(sortByChoice([app, skill], [app], "ignore")).toStrictEqual({
      ignored: [app, skill],
      kept: [],
    });
  });
});
