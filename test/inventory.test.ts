import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Ref, Stream } from "effect";
import { TestClock } from "effect/testing";

import { Inventory } from "../src/cli/inventory.ts";
import { Lists } from "../src/cli/lists/lists.ts";
import { Apps } from "../src/cli/mac/apps.ts";
import { Setup } from "../src/cli/setup.ts";
import { Sync } from "../src/cli/sync.ts";
import type { ItemState, Kind } from "../src/shared/domain.ts";
import { makeMachine } from "./fixture.ts";

const names = Effect.fnUntraced(function* (kind: Kind, state: ItemState) {
  const inventory = yield* Inventory;
  const sections = yield* inventory.sections;
  return sections
    .filter((section) => section.kind === kind)
    .flatMap((section) => section.items.filter((item) => item.state === state))
    .map((item) => item.name);
});

describe("what is installed", () => {
  it.effect("ignores the link a renamed cask leaves behind", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* Effect.gen(function* () {
        expect(yield* names("app", "unlisted")).toStrictEqual(["figma"]);
        expect(yield* names("app", "listed")).toStrictEqual(["linear"]);
        expect(yield* names("app", "missing")).toStrictEqual(["zed"]);
      }).pipe(Effect.provide(machine.layer));
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("finds a listed tool under its alias, once", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* Effect.gen(function* () {
        expect(yield* names("tool", "listed")).toStrictEqual(["python"]);
        expect(yield* names("tool", "unlisted")).toStrictEqual([
          "anomalyco/tap/opentunnel",
          "jq",
        ]);
      }).pipe(Effect.provide(machine.layer));
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("tells servers apart by what both agents have", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* Effect.gen(function* () {
        expect(yield* names("mcp", "missing")).toStrictEqual(["mdn"]);
        expect(yield* names("mcp", "unlisted")).toStrictEqual(["paper"]);
      }).pipe(Effect.provide(machine.layer));
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("describes skills and says why one can't be kept", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const { sections } = yield* Inventory.use(
        (inventory) => inventory.overview
      ).pipe(Effect.provide(machine.layer));
      const hex = sections
        .flatMap((section) => section.items)
        .find((item) => item.name === "hex");

      expect(hex?.about).toBe("Read dictations.");
      expect(hex?.keep).toContain("Another app installed this skill");
      expect(hex?.remove).toBeNull();
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("an app for another profile", () => {
  it.effect("is no open question here, and stays on its list", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* Effect.gen(function* () {
        const inventory = yield* Inventory;
        const lists = yield* Lists;
        yield* inventory.keep({ kind: "app", name: "figma" });
        yield* lists.assign("app", "figma", "work");
        yield* lists.useProfiles(["private"]);

        expect(yield* names("app", "elsewhere")).toStrictEqual(["figma"]);
        expect((yield* inventory.overview).profiles).toStrictEqual({
          all: ["private", "work"],
          here: ["private"],
        });

        const error = yield* Effect.flip(
          inventory.keep({ kind: "app", name: "figma" })
        );

        expect(error.message).toContain("on the list for work");
      }).pipe(Effect.provide(machine.layer));
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("things for other machines", () => {
  it.effect("show with a label, and nothing can be done with them", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const brewfile = "~/.config/mise/Brewfile";
      const before = yield* machine.read(brewfile);
      yield* machine.write(brewfile, `${before}brew "podman" unless OS.mac?\n`);
      yield* machine.write(
        "~/.config/mise/config.toml",
        '[dotfiles]\n"~/.zshrc" = { mode = "track", variants = [{ os = "linux" }] }\n'
      );
      const { files, sections } = yield* Inventory.use(
        (inventory) => inventory.overview
      ).pipe(Effect.provide(machine.layer));
      const podman = sections
        .flatMap((section) => section.items)
        .find((item) => item.name === "podman");

      expect(podman).toMatchObject({
        only: "Linux only",
        remove: null,
        state: "away",
      });
      expect(files).toMatchObject([
        { only: "Linux only", path: "~/.zshrc", type: "absent" },
      ]);
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("apps from elsewhere", () => {
  it.effect("include one in a folder that is named after it", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* machine.write("~/Shared/Draw 2027/Draw.app/Contents/x", "");
      yield* machine.write("~/Shared/Draw 2027/Uninstall.app/Contents/x", "");
      const others = yield* Apps.use((apps) => apps.others).pipe(
        Effect.provide(machine.layer)
      );
      const titles = others.map(({ name }) => name);

      expect(titles).toContain("Draw 2027");
      expect(titles).not.toContain("Uninstall");
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("deciding", () => {
  it.effect("keeps, ignores and undoes without changing anything else", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const brewfile = yield* machine.read("~/.config/mise/Brewfile");
      const agents = yield* machine.read("~/.config/mise/agents.toml");
      yield* Effect.gen(function* () {
        const inventory = yield* Inventory;
        const lists = yield* Lists;
        const kept = yield* inventory.keep({ kind: "tool", name: "jq" });
        const ignored = yield* inventory.ignore({ kind: "skill", name: "hex" });

        expect(yield* machine.read("~/.config/mise/Brewfile")).toBe(
          `${brewfile}brew "jq"\n`
        );
        expect(yield* names("skill", "ignored")).toStrictEqual(["hex"]);

        yield* lists.undo(kept);
        yield* lists.undo(ignored);

        expect(yield* machine.read("~/.config/mise/Brewfile")).toBe(brewfile);
        expect(yield* machine.read("~/.config/mise/agents.toml")).toBe(agents);
      }).pipe(Effect.provide(machine.layer));
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("refuses what is not waiting for a decision", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const error = yield* Inventory.use((inventory) =>
        inventory.keep({ kind: "app", name: 'x"; system "rm' })
      ).pipe(Effect.provide(machine.layer), Effect.flip);

      expect(error.message).toContain("no longer waiting");
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("lists for one profile", () => {
  const wanted = Effect.fnUntraced(function* (profile: string) {
    const machine = yield* makeMachine();
    yield* machine.write("~/.config/dotfiles/profiles", `${profile}\n`);
    yield* machine.write("~/.config/mise/agents.work.toml", '[npm]\nt3 = ""\n');
    yield* machine.write(
      "~/.config/mise/agents/mcp.work.toml",
      '[mcp_servers.paper]\ncommand = "paper"\n'
    );
    const items = yield* Inventory.use((inventory) => inventory.sections).pipe(
      Effect.provide(machine.layer),
      Effect.map((sections) => sections.flatMap((section) => section.items))
    );
    const about = (name: string) => {
      const item = items.find((one) => one.name === name);
      return [item?.state, item?.profile];
    };
    return { about, machine };
  });

  it.effect("count on a machine with that profile", () =>
    Effect.gen(function* () {
      const { about, machine } = yield* wanted("work");
      yield* Setup.use((setup) => Stream.runDrain(setup.events)).pipe(
        Effect.provide(machine.layer)
      );

      expect(about("t3")).toStrictEqual(["listed", "work"]);
      // Codex does not have it yet.
      expect(about("paper")).toStrictEqual(["missing", "work"]);
      expect(about("mdn")).toStrictEqual(["missing", null]);
      expect(yield* Ref.get(machine.ran)).toContain(
        "mise -E work dot apply --yes"
      );
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect(
    "are for elsewhere on another machine, and can be edited there",
    () =>
      Effect.gen(function* () {
        const { about, machine } = yield* wanted("private");
        yield* Lists.use((lists) => lists.drop("npm", "t3")).pipe(
          Effect.provide(machine.layer)
        );

        expect(about("t3")).toStrictEqual(["elsewhere", "work"]);
        expect(about("paper")).toStrictEqual(["elsewhere", "work"]);
        expect(yield* machine.read("~/.config/mise/agents.work.toml")).toBe(
          "[npm]\n"
        );
      }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("installing", () => {
  it.effect("runs only what is needed and reports a step that failed", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const events = yield* Setup.use((setup) =>
        Stream.runCollect(setup.events)
      ).pipe(Effect.provide(machine.layer));
      const ran = yield* Ref.get(machine.ran);

      expect(
        ran.map((command) => command.split(" ").slice(0, 3).join(" "))
      ).toStrictEqual([
        "mise dot apply",
        "brew bundle install",
        "npx -y skills@latest",
        "claude mcp add-json",
        "codex mcp add",
      ]);
      expect([...events].at(-1)).toStrictEqual({
        _tag: "Finished",
        failed: [expect.stringContaining("shadcn/improve")],
      });
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("syncing", () => {
  it.effect("is fine when mise watches and nothing waits", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* machine.write("~/.local/state/mise/history/health.json", "{}");

      expect(
        yield* Sync.use((sync) => sync.problems).pipe(
          Effect.provide(machine.layer)
        )
      ).toStrictEqual([]);
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("asks for nothing where mise keeps no history", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine({
        answers: { "pgrep -f mise dot watch": undefined },
      });
      const problems = Sync.use((sync) => sync.problems).pipe(
        Effect.provide(machine.layer)
      );

      expect(yield* problems).toStrictEqual([]);

      yield* machine.write("~/.local/state/mise/history/health.json", "{}");

      expect(yield* problems).toStrictEqual([
        expect.stringContaining("edits are not being saved"),
      ]);
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("reports a push that keeps failing, not a short hiccup", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const problems = Sync.use((sync) => sync.problems).pipe(
        Effect.provide(machine.layer)
      );
      yield* machine.write(
        "~/.local/state/mise/history/sync.json",
        JSON.stringify({ failing_since: "1970-01-01T00:00:00.000Z" })
      );
      yield* TestClock.adjust("5 minutes");

      expect(yield* problems).toStrictEqual([]);

      yield* TestClock.adjust("10 minutes");

      expect(yield* problems).toStrictEqual([
        expect.stringContaining("pushing them fails"),
      ]);
    }).pipe(Effect.provide(NodeServices.layer))
  );
});
