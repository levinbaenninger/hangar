import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Ref, Stream } from "effect";

import { hurdleOf, pickCask } from "../src/cli/casks.ts";
import { Changes } from "../src/cli/changes.ts";
import { Contents } from "../src/cli/contents.ts";
import { Inventory } from "../src/cli/inventory.ts";
import { Shell } from "../src/cli/shell.ts";
import { asEvents } from "../src/cli/tasks.ts";
import type { ItemKey, Kind } from "../src/shared/domain.ts";
import { addPstack, cask, makeMachine } from "./fixture.ts";

/** Uninstalls the way the page does, and answers with the error if there is one. */
const remove = Effect.fnUntraced(function* (...items: ItemKey[]) {
  const changes = yield* Changes;
  const shell = yield* Shell;
  return yield* asEvents(shell, (run) => changes.remove(items, run)).pipe(
    Stream.runCollect,
    Effect.as(""),
    Effect.catch((error) => Effect.succeed(error.message))
  );
});

const list = "~/.config/mise/Brewfile";
const agentsList = "~/.config/mise/agents.toml";

describe("uninstalling", () => {
  it.effect("takes a thing off its list once it is gone", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const agents = yield* machine.read(agentsList);
      const error = yield* remove(
        { kind: "app", name: "linear" },
        { kind: "skill", name: "tdd" }
      ).pipe(Effect.provide(machine.layer));

      expect(error).toBe("");
      expect(yield* Ref.get(machine.ran)).toStrictEqual([
        "brew uninstall --cask linear",
        "npx -y skills@latest remove tdd --global --yes",
      ]);
      expect(yield* machine.read(list)).not.toContain("linear");
      expect(yield* machine.read(agentsList)).toBe(
        agents.replace('tdd = "mattpocock/skills"\n', "")
      );
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("keeps the list as it is when uninstalling fails", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const before = yield* machine.read(list);
      const error = yield* remove({ kind: "tool", name: "python" }).pipe(
        Effect.provide(machine.layer)
      );

      expect(error).toContain("Still installed");
      expect(yield* machine.read(list)).toBe(before);
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("leaves a line alone that is meant for another machine", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const other = `${yield* machine.read(list)}cask "figma" if OS.linux?\n`;
      yield* machine.write(list, other);
      const error = yield* remove({ kind: "app", name: "figma" }).pipe(
        Effect.provide(machine.layer)
      );

      expect(error).toBe("");
      expect(yield* Ref.get(machine.ran)).toStrictEqual([
        "brew uninstall --cask figma",
      ]);
      expect(yield* machine.read(list)).toBe(other);
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("only changes the list when nothing is installed", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const error = yield* remove(
        { kind: "app", name: "zed" },
        { kind: "skill", name: "improve" },
        { kind: "mcp", name: "mdn" }
      ).pipe(Effect.provide(machine.layer));

      expect(error).toBe("");
      expect(yield* Ref.get(machine.ran)).toStrictEqual([]);
      expect(yield* machine.read(list)).not.toContain("zed");
      expect(yield* machine.read(agentsList)).not.toContain("improve");
      expect(yield* machine.read("~/.config/mise/agents/mcp.toml")).toBe("");
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect.each([
    ["app", "made-up --force"],
    ["skill", "hex"],
    ["skill", "t3-pstack:tdd"],
  ] as const satisfies [Kind, string][])("refuses %s %s", ([kind, name]) =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      yield* addPstack(machine);
      const error = yield* remove(
        { kind: "app", name: "linear" },
        { kind, name }
      ).pipe(Effect.provide(machine.layer));

      expect(error).not.toBe("");
      expect(yield* Ref.get(machine.ran)).toStrictEqual([]);
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("skills that came with something else", () => {
  it.effect("ask for no decision", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      yield* addPstack(machine);
      const sections = yield* Inventory.use(
        (inventory) => inventory.sections
      ).pipe(Effect.provide(machine.layer));
      const included = sections
        .flatMap((section) => section.items)
        .filter((item) => item.state === "included");

      expect(
        included.map(({ name, note }) => `${name}: ${note}`)
      ).toStrictEqual([
        "rex: Comes with Rex",
        "t3-pstack:tdd: Comes with the plugin t3-pstack",
      ]);
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("moving an app to Homebrew", () => {
  it.effect("adopts it and puts it on the list", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const before = yield* machine.read(list);
      yield* Effect.gen(function* () {
        const changes = yield* Changes;
        const shell = yield* Shell;
        yield* asEvents(shell, (run) => changes.move(["Rex"], run)).pipe(
          Stream.runDrain
        );
      }).pipe(Effect.provide(machine.layer));

      expect(yield* Ref.get(machine.ran)).toStrictEqual([
        "brew install --cask --adopt rex",
      ]);
      expect(yield* machine.read(list)).toBe(
        `${before}cask "rex" if OS.mac?\n`
      );
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("refuses an app that only has the same name", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const error = yield* Changes.use((changes) =>
        changes.move(["Rex", "Steam"], () => Effect.succeed(true))
      ).pipe(Effect.provide(machine.layer), Effect.flip);

      expect(error.message).toContain("surely Steam");
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it("prefers the stable cask, and needs a single one", () => {
    const stable = cask("a", "A.app", "com.a");
    const beta = cask("a@beta", "A.app", "com.a");
    const twin = cask("b", "A.app", "com.a");
    const app = { bundleId: "com.a" };

    expect(pickCask([beta, stable], app)).toBe(stable);
    expect(pickCask([beta], app)).toBe(beta);
    expect(pickCask([stable, twin], app)).toBeUndefined();
    expect(pickCask([stable], { bundleId: "" })).toBeUndefined();
  });

  it.each([
    [true, "1.0", "/Applications", null],
    [false, "2.0", "/Applications", null],
    [false, "1.0", "/Applications", "Both have to be the same"],
    [true, "2.0", "/Users/me/Applications", "second copy"],
  ] as const)(
    "with updates %s, version %s in %s: %s",
    (updates, version, folder, expected) => {
      const hurdle = hurdleOf(
        { ...cask("a", "A.app", "com.a"), auto_updates: updates },
        { bundleId: "com.a", path: `${folder}/A.app`, version },
        "/Applications"
      );

      expect(hurdle ?? "").toContain(expected ?? "");
      expect(hurdle === null).toBe(expected === null);
    }
  );
});

describe("looking into a file or skill", () => {
  it.effect("shows tracked files and what is in a skill", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      yield* addPstack(machine);
      const { file, skill } = yield* Effect.gen(function* () {
        const contents = yield* Contents;
        return {
          file: yield* contents.read({
            name: "~/.zshrc",
            path: "",
            type: "file",
          }),
          skill: yield* contents.read({
            name: "t3-pstack:tdd",
            path: "",
            type: "skill",
          }),
        };
      }).pipe(Effect.provide(machine.layer));

      expect(file.text).toBe("# mine\nalias ll=ls\n");
      expect(skill).toMatchObject({ files: ["SKILL.md"], path: "SKILL.md" });
      expect(skill.text).toContain("Another one.");
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect.each([
    ["file", "~/.ssh/id_ed25519", ""],
    ["skill", "tdd", "../../.skill-lock.json"],
    ["skill", "../..", ""],
    ["plugin", "nope", ""],
  ] as const)("does not show %s %s %s", ([type, name, path]) =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const error = yield* Contents.use((contents) =>
        contents.read({ name, path, type })
      ).pipe(Effect.provide(machine.layer), Effect.flip);

      expect(error.message).toContain("not here");
    }).pipe(Effect.provide(NodeServices.layer))
  );
});
