import { stripVTControlCharacters } from "node:util";

import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { TestConsole } from "effect/testing";

import * as Terminal from "../src/cli/terminal.ts";
import { makeMachine } from "./fixture.ts";

type Machine = Effect.Success<ReturnType<typeof makeMachine>>;

/** Runs commands one after another, and answers with all they print. */
const run = <E extends { readonly message: string }, R>(
  machine: Machine,
  ...commands: readonly Effect.Effect<void, E, R>[]
) =>
  Effect.gen(function* () {
    const before = (yield* TestConsole.logLines).length;
    const errors: string[] = [];
    for (const command of commands) {
      const error = yield* command.pipe(
        Effect.as([]),
        Effect.catch(({ message }) => Effect.succeed([message]))
      );
      errors.push(...error);
    }
    const printed = [
      ...(yield* TestConsole.logLines).slice(before),
      ...(yield* TestConsole.errorLines),
    ].map((line) => stripVTControlCharacters(String(line)));
    return { errors, printed };
  }).pipe(Effect.provide(machine.layer));

const brewfile = "~/.config/mise/Brewfile";
const agents = "~/.config/mise/agents.toml";

const listAs = (json: boolean, kind: "app" | "file" | "other") =>
  Terminal.list({ json, kind: Option.some(kind) });

describe("dot", () => {
  it.effect("sums up what is here", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const { printed } = yield* run(machine, Terminal.show);

      expect(printed.join("\n")).toMatchInlineSnapshot(`
        "
          ✓ Files               1 tracked, edits are saved and pushed
          • Apps                1 installed, 1 missing, 1 not on the list
          • Command line tools  1 installed, 2 not on the list
          • Skills              1 installed, 1 missing, 1 not on the list
          ✓ Claude plugins      0 installed
          • MCP servers         0 installed, 1 missing, 1 not on the list
          • npm tools           0 installed, 1 not on the list
          • Machines            2 of 2 online, 1 shared port, mac drops off Tailscale in 10 days, server drops off Tailscale in 10 days

          Missing  dot apply, or dot remove NAME
            Apps: zed
            Skills: improve
            MCP servers: mdn

          Not on the list  dot add NAME, dot ignore NAME or dot remove NAME
            Apps: figma
            Command line tools: anomalyco/tap/opentunnel, jq
            Skills: hex
            MCP servers: paper
            npm tools: t3

          dot open shows everything. dot --help lists the commands.
        "
      `);
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("lists one kind, also for programs", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const { printed } = yield* run(
        machine,
        listAs(false, "app"),
        listAs(true, "file"),
        listAs(true, "other")
      );

      expect(printed[0]).toMatchInlineSnapshot(`
        "app     unlisted   figma
        app     listed     linear
        app     missing    zed"
      `);
      expect(printed[1]?.replace(/"\d{4}-.*"/u, '"some day"'))
        .toMatchInlineSnapshot(`
        "[
          {
            "changedAt": "some day",
            "kind": "file",
            "name": "~/.zshrc",
            "only": "",
            "origin": "",
            "state": "listed",
            "type": "file"
          }
        ]"
      `);
      expect(printed[2]).toMatchInlineSnapshot(`
        "[
          {
            "homebrew": "rex",
            "hurdle": null,
            "isFromStore": false,
            "kind": "other",
            "name": "Rex",
            "state": "unmanaged"
          },
          {
            "homebrew": null,
            "hurdle": null,
            "isFromStore": false,
            "kind": "other",
            "name": "Steam",
            "state": "unmanaged"
          },
          {
            "homebrew": "zoom",
            "hurdle": null,
            "isFromStore": false,
            "kind": "other",
            "name": "Zoom",
            "state": "unmanaged"
          }
        ]"
      `);
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("deciding in the terminal", () => {
  it.effect("adds and ignores by the short name", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const before = yield* machine.read(brewfile);
      const { errors, printed } = yield* run(
        machine,
        Terminal.add("opentunnel"),
        Terminal.add("hex"),
        Terminal.ignore("hex"),
        Terminal.ignore("hex")
      );

      expect(printed).toMatchInlineSnapshot(`
        [
          "anomalyco/tap/opentunnel: added to Brewfile",
          "hex: Another app installed this skill, so only that app can bring it back.",
          "hex: ignored from now on",
        ]
      `);
      expect(errors).toMatchInlineSnapshot(`
        [
          "nothing called 'hex' is installed and off the list. Run \`dot\` to see what is.",
        ]
      `);
      expect(yield* machine.read(brewfile)).toBe(
        `${before}brew "anomalyco/tap/opentunnel"\n`
      );
      expect(yield* machine.read(agents)).toContain('hex = ""\n');
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("says which profile an app or tool is for", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const list = 'brew "tap/tap/both"\ncask "both"\nbrew "one" # fine\n';
      yield* machine.write(brewfile, list);
      const { errors, printed } = yield* run(
        machine,
        Terminal.profile([]),
        Terminal.profile(["work", "private", "work"]),
        Terminal.assign(["tap/one"], "work"),
        Terminal.assign(["one", "both"], "all"),
        Terminal.assign(["one", "none"], "all"),
        Terminal.assign(["one"], "Work")
      );

      expect(printed).toMatchInlineSnapshot(`
        [
          "This machine has no profile. Set one with: dot profile private",
          "This machine is for: work, private",
          "tap/one: for work",
        ]
      `);
      expect(errors).toMatchInlineSnapshot(`
        [
          "'both' is both an app and a tool. Edit the Brewfile instead.",
          "no app or tool called 'none' is in the Brewfile.",
          "'Work' is no name for a profile. Use lower case, like work.",
        ]
      `);
      expect(yield* machine.read(brewfile)).toContain(
        list.replace('"one"', '"one" if profile?("work")')
      );
      expect(yield* machine.read("~/.config/dotfiles/profiles")).toBe(
        "work\nprivate\n"
      );
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("changing things in the terminal", () => {
  it.effect("removes one thing, and asks when a name is not clear", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* machine.write(
        "~/.agents/skills/linear/SKILL.md",
        "---\ndescription: x\n---\n"
      );
      yield* machine.write(
        "~/.agents/.skill-lock.json",
        JSON.stringify({ skills: { linear: { source: "a/b" } } })
      );
      const { errors, printed } = yield* run(
        machine,
        Terminal.remove("linear", Option.none()),
        Terminal.remove("nothing", Option.none()),
        Terminal.remove("zed", Option.some("skill")),
        Terminal.remove("zed", Option.some("app")),
        Terminal.move("Nobody")
      );

      expect(printed).toMatchInlineSnapshot(`
        [
          "
        Done.",
        ]
      `);
      expect(errors).toMatchInlineSnapshot(`
        [
          "'linear' is in several lists. Say which with --kind app or skill.",
          "nothing called 'nothing' can be removed.",
          "nothing called 'zed' can be removed.",
          "Homebrew has no app that is surely Nobody.",
        ]
      `);
      expect(yield* machine.read(brewfile)).not.toContain("zed");
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("shares a port, and says how to stop that", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const { errors, printed } = yield* run(
        machine,
        Terminal.share(5173, "https"),
        Terminal.unshare(5173),
        Terminal.unshare(5173),
        Terminal.warn
      );

      expect(printed).toMatchInlineSnapshot(`
        [
          "https://mac.tail1.ts.net:5173
        Your other machines can open this now, also after a restart. Stop with: dot unshare 5173",
          "Port 5173 is no longer shared.",
          "⚠ tailscale: this machine drops off Tailscale in 10 days; run \`dot renew\`",
        ]
      `);
      expect(errors).toMatchInlineSnapshot(`
        [
          "Port 5173 is not shared.",
        ]
      `);
    }).pipe(Effect.provide(NodeServices.layer))
  );
});
