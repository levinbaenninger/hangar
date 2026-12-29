import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Stream } from "effect";

import { Inventory } from "../src/cli/inventory.ts";
import { Setup } from "../src/cli/setup.ts";
import { Shell } from "../src/cli/system/shell.ts";
import { asEvents } from "../src/cli/system/tasks.ts";
import { makeMachine } from "./fixture.ts";

type Machine = Effect.Success<ReturnType<typeof makeMachine>>;

const apply = (machine: Machine) =>
  Setup.use((setup) => Stream.runDrain(setup.events)).pipe(
    Effect.provide(machine.layer)
  );

const update = (machine: Machine) =>
  Effect.gen(function* () {
    const setup = yield* Setup;
    const shell = yield* Shell;
    yield* asEvents(shell, setup.update).pipe(Stream.runDrain);
  }).pipe(Effect.provide(machine.layer));

/** Wants more than the machine has, of everything that is set up. */
const want = Effect.fnUntraced(function* (machine: Machine) {
  const lists = "~/.config/mise";
  yield* machine.write("~/.config/dotfiles/profiles", "private work\n");
  yield* machine.write(
    `${lists}/agents.toml`,
    '[skills]\nhex = "kit/hex"\nimprove = "shadcn/improve"\nplan = "acme/plan"\n\n[codex-skills]\nlater = "acme/plan"\n\n[claude-plugins]\n"tidy@acme" = "acme/plugins"\n\n[npm]\nt3 = ""\nnew-tool = ""\n'
  );
  yield* machine.write(
    `${lists}/agents/mcp.toml`,
    '[mcp_servers.mdn]\nurl = "https://mdn"\n\n[mcp_servers.paper]\ncommand = "paper"\nargs = ["new"]\n\n[mcp_servers.same]\ncommand = "same"\nenv = { A = "1", B = "2" }\n'
  );
  yield* machine.write(
    "~/.claude.json",
    JSON.stringify({
      mcpServers: {
        paper: { command: "paper", type: "stdio" },
        // In another order, which is no reason to reset its login.
        same: {
          args: [],
          command: "same",
          env: { B: "2", A: "1" },
          type: "stdio",
        },
      },
    })
  );
  yield* machine.write(`${lists}/shares.toml`, '[mac]\n8080 = "http"\n');
});

describe("hangar apply", () => {
  it.effect("installs everything that is missing, in this order", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* want(machine);
      yield* machine.write("~/.config/mise/hooks/after-apply", "#!/bin/sh");
      yield* apply(machine);

      expect(yield* machine.commands).toMatchInlineSnapshot(`
        [
          "mise -E private,work dot apply --yes",
          "brew bundle install --no-upgrade --file=~/.config/mise/Brewfile",
          "vp add -g new-tool",
          "npx -y skills@latest add kit/hex --global --agent codex --yes --skill hex",
          "npx -y skills@latest add shadcn/improve --global --agent codex --yes --skill improve",
          "npx -y skills@latest add acme/plan --global --agent codex --yes --skill plan --skill later",
          "claude plugin install --scope user tidy@acme",
          "claude mcp add-json --scope user mdn {"type":"http","url":"https://mdn"}",
          "claude mcp remove --scope user paper",
          "claude mcp add-json --scope user paper {"args":["new"],"command":"paper","type":"stdio"}",
          "codex mcp add mdn --url https://mdn",
          "codex mcp add paper -- paper new",
          "codex mcp add same --env A=1 --env B=2 -- same",
          "tailscale serve --yes --bg --http=8080 8080",
          "~/.config/mise/hooks/after-apply",
        ]
      `);
      // Claude finds the skill where Codex has it.
      expect(yield* machine.read("~/.claude/skills/hex/SKILL.md")).toContain(
        "Read dictations."
      );
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect(
    "installs Claude Code when a list needs it, and leaves a broken setup of Codex alone",
    () =>
      Effect.gen(function* () {
        const machine = yield* makeMachine({
          isMac: false,
          without: ["claude", "codex"],
        });
        yield* machine.write("~/.codex/config.toml", "= broken");
        yield* machine.write(
          "~/.claude.json",
          JSON.stringify({
            mcpServers: { mdn: { type: "http", url: "https://mdn" } },
          })
        );
        yield* apply(machine);

        expect(yield* machine.commands).toMatchInlineSnapshot(`
        [
          "mise dot apply --yes",
          "bash -c curl -fsSL https://claude.ai/install.sh | bash",
          "npx -y skills@latest add shadcn/improve --global --agent codex --yes --skill improve",
        ]
      `);
      }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("a machine without mise and Codex", () => {
  it.effect("gets its MCP servers in Claude Code, and nothing is missing", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine({ without: ["codex", "mise"] });
      yield* machine.write("~/.config/mise/agents.toml", "");
      yield* apply(machine);

      expect(yield* machine.commands).toStrictEqual([
        "brew bundle install --no-upgrade --file=~/.config/mise/Brewfile",
        'claude mcp add-json --scope user mdn {"type":"http","url":"https://mdn"}',
      ]);

      yield* machine.write(
        "~/.claude.json",
        JSON.stringify({
          mcpServers: { mdn: { type: "http", url: "https://mdn" } },
        })
      );
      const items = yield* Inventory.use((inventory) => inventory.items).pipe(
        Effect.provide(machine.layer)
      );

      expect(items.find(({ name }) => name === "mdn")?.state).toBe("listed");
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("hangar apply and hangar update without any lists", () => {
  it.effect("installs and updates nothing", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine({ without: ["claude"] });
      yield* machine.removeAll("~/.config/mise");
      yield* apply(machine);
      yield* update(machine);

      expect(yield* machine.commands).toStrictEqual(["mise dot apply --yes"]);
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("hangar update", () => {
  it.effect("updates what no other program updates", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* want(machine);
      yield* update(machine);

      expect(yield* machine.commands).toMatchInlineSnapshot(`
        [
          "npx -y skills@latest update --global --yes",
          "claude plugin marketplace update",
          "claude plugin update --scope user tidy@acme",
          "vp update -g",
        ]
      `);
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect(
    "updates Hangar where its source is, then runs the user's script",
    () =>
      Effect.gen(function* () {
        const machine = yield* makeMachine();
        yield* machine.write("~/.local/share/hangar/source/package.json", "{}");
        yield* machine.write("~/.config/mise/hooks/after-update", "#!/bin/sh");
        yield* update(machine);

        expect(yield* machine.commands).toMatchInlineSnapshot(`
        [
          "npx -y skills@latest update --global --yes",
          "git -C ~/.local/share/hangar/source pull --ff-only",
          "vp -C ~/.local/share/hangar/source install",
          "vp -C ~/.local/share/hangar/source run deploy",
          "~/.config/mise/hooks/after-update",
        ]
      `);
      }).pipe(Effect.provide(NodeServices.layer))
  );
});
