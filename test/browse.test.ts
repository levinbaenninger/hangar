import { describe, expect, it } from "@effect/vitest";

import { matches, toBlocks } from "../src/shared/browse.ts";

const row = (title: string, origin = "", words = "") => ({
  origin,
  title,
  words,
});
const names = (rows: ReturnType<typeof row>[], first?: string[]) =>
  toBlocks(rows, first).map(
    (block) =>
      `${block.title}: ${block.rows.map(({ title }) => title).join(" ")}`
  );

describe("a long list", () => {
  it("groups what comes from the same place, and nothing on its own", () => {
    expect(
      names([row("a", "matt"), row("b", "solo"), row("c", "matt"), row("d")])
    ).toStrictEqual(["matt: a c", "Other: b d"]);
  });

  it("has no headings without a group", () => {
    expect(names([row("a", "x"), row("b")])).toStrictEqual([": a b"]);
  });

  it("can put one group first", () => {
    const rows = [row("a", "x"), row("b", "x"), row("c", "y"), row("d", "y")];

    expect(names(rows, ["y"])).toStrictEqual(["y: c d", "x: a b"]);
  });

  it("keeps a heading the user wrote, even over one row", () => {
    const rows = [row("a", "Fonts"), row("b")];

    expect(
      toBlocks(rows, [], () => true).map(({ title }) => title)
    ).toStrictEqual(["Fonts", "Other"]);
  });

  it("finds words anywhere, in any order", () => {
    const tdd = row("tdd", "mattpocock/skills", "Test first, Codex only");

    expect(matches(tdd, "codex MATT")).toBeTruthy();
    expect(matches(tdd, "")).toBeTruthy();
    expect(matches(tdd, "tdd claude")).toBeFalsy();
  });
});
