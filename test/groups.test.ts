import { describe, expect, it } from "@effect/vitest";

import type { Item, ItemState, Kind } from "../src/shared/domain.ts";
import { firstSentence, toGroups } from "../src/shared/groups.ts";

const item = (
  kind: Kind,
  name: string,
  about = "",
  state: ItemState = "unlisted"
): Item => ({
  about,
  homepage: null,
  keep: "",
  kind,
  name,
  note: "",
  origin: "",
  only: "",
  profile: null,
  remove: null,
  state,
  title: name,
});

const summary = (items: readonly Item[]) =>
  toGroups(items).map((group) => `${group.title}: ${group.about}`);

describe("items that belong together need one decision", () => {
  it("joins an app and its skill", () => {
    expect(
      summary([item("app", "hex"), item("skill", "hex", "Dictate. Then more.")])
    ).toStrictEqual(["hex: App and skill"]);
  });

  it("joins skills that extend another one, but not lookalikes", () => {
    expect(
      summary([
        item("skill", "plan"),
        item("skill", "plan-review"),
        item("skill", "plan-last"),
        item("skill", "planner"),
      ])
    ).toStrictEqual(["plan: 3 skills", "planner: Skill"]);
  });

  it("joins versions and says when a newer one is kept already", () => {
    expect(
      summary([
        item("tool", "dotnet", "", "listed"),
        item("tool", "dotnet@8", ".NET Core"),
        item("tool", "dotnet@9", ".NET Core"),
      ])
    ).toStrictEqual(["dotnet@8, dotnet@9: 2 tools, dotnet is on your list"]);
  });

  it("describes a single item by what it does", () => {
    expect(
      summary([item("app", "figma", "Design tool. For teams.")])
    ).toStrictEqual(["figma: Design tool"]);
  });

  it("asks only about what is undecided", () => {
    expect(
      toGroups([
        item("app", "a", "", "ignored"),
        item("app", "b", "", "listed"),
      ])
    ).toStrictEqual([]);
  });

  it("shortens long descriptions to their first sentence", () => {
    expect(firstSentence("Use .NET 8. Not 9.")).toBe("Use .NET 8");
    expect(firstSentence("No full stop")).toBe("No full stop");
  });
});
