import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { Inventory } from "../src/cli/inventory.ts";
import type { Item, Section } from "../src/shared/domain.ts";
import { addPluginFolder, makeMachine } from "./fixture.ts";

const brewfile = `# Languages
brew "python" # runs things
brew "someone/tap/podman" if OS.linux?

# Desktop (all of them)
cask "linear" if OS.mac?
cask "teams" unless host?("test")
if OS.mac?
  cask "zed"
  cask "someone/tap/hex" if profile?("work")
end

# Added with \`hangar add\`
cask "figma" if OS.linux?
cask "figma" if profile?("work")
brew "jq" if OS.linux?
`;

const agents = `[skills]
improve = "shadcn/improve"

[codex-skills]
tdd = "mattpocock/skills"
review = "acme/plugins"

[claude-plugins]
"tidy@acme" = "acme/plugins"
"gone@acme" = "acme/plugins"

[plugin-folders]
"~/.local/share/t3-pstack/plugin" = "chhoumann/t3-pstack"

[npm]
wanted = "Does things"

[ignore]
source = "installed by src"
hex = ""
`;

const servers = {
  both: { command: "both", type: "stdio" },
  half: { command: "half", type: "stdio" },
  own: { type: "http", url: "https://own?api_key=1" },
};

type Machine = Effect.Success<ReturnType<typeof makeMachine>>;

/** Something of every kind, in every state. */
const fill = Effect.fnUntraced(function* (machine: Machine) {
  const lists = "~/.config/mise";
  yield* addPluginFolder(machine);
  yield* machine.write(`${lists}/Brewfile`, brewfile);
  yield* machine.write(`${lists}/agents.toml`, agents);
  yield* machine.write(
    `${lists}/agents.work.toml`,
    '[npm]\nt3 = ""\n"@acme/cli" = ""\n\n[skills]\nplan = "acme/plan"\n'
  );
  yield* machine.write(
    `${lists}/agents/mcp.toml`,
    '[mcp_servers.both]\ncommand = "both"\n\n[mcp_servers.half]\ncommand = "half"\n'
  );
  yield* machine.write(
    `${lists}/agents/mcp.work.toml`,
    '[mcp_servers.job]\nurl = "https://job"\n'
  );
  yield* machine.write(
    "~/.claude.json",
    JSON.stringify({ mcpServers: servers })
  );
  yield* machine.write(
    "~/.codex/config.toml",
    '[mcp_servers.both]\ncommand = "both"\n[mcp_servers.other]\ncommand = "other"\n'
  );
  yield* machine.write(
    "~/.claude/plugins/installed_plugins.json",
    JSON.stringify({
      plugins: {
        "extra@shop": [{ installPath: machine.at("~/plugins/extra") }],
        "tidy@acme": [{ installPath: machine.at("~/plugins/tidy") }],
      },
    })
  );
  yield* machine.write(
    "~/.claude/plugins/known_marketplaces.json",
    JSON.stringify({
      acme: { source: { repo: "acme/plugins" } },
      shop: { source: { url: "https://shop.git" } },
    })
  );
  yield* machine.write(
    "~/plugins/tidy/.claude-plugin/plugin.json",
    JSON.stringify({ name: "tidy" })
  );
  const skill = "---\ndescription: Looks again.\n---\n";
  yield* machine.write("~/plugins/tidy/skills/review/SKILL.md", skill);
  yield* machine.write("~/plugins/tidy/skills/sweep/SKILL.md", skill);
  yield* machine.write("~/.claude/skills/source/SKILL.md", skill);
});

/** One line for each item, without what is empty. */
const line = (item: Item) =>
  [
    `${item.kind} ${item.name}: ${item.state}`,
    item.title === item.name ? "" : `title ${item.title}`,
    item.about && `about ${item.about}`,
    item.homepage !== null && `homepage ${item.homepage}`,
    item.note && `note ${item.note}`,
    item.origin && `origin ${item.origin}`,
    item.only && `only ${item.only}`,
    item.profile !== null && `profile ${item.profile}`,
    item.remove && `remove ${item.remove}`,
    typeof item.keep === "string"
      ? `keep: ${item.keep}`
      : `keep ${item.keep.file}: ${item.keep.line}`,
  ]
    .filter(Boolean)
    .join(" | ");

const lines = (sections: readonly Section[]) =>
  sections.flatMap(({ error, items, kind }) =>
    error === null ? items.map(line) : [`${kind}: ${error}`]
  );

describe("every kind of thing", () => {
  it.effect("has a state, and says what can be done with it", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* fill(machine);
      const { sections } = yield* Inventory.use(
        (inventory) => inventory.overview
      ).pipe(Effect.provide(machine.layer));

      expect(lines(sections)).toMatchInlineSnapshot(`
        [
          "app figma: elsewhere | title Figma | only Work only | profile work | remove uninstall | keep Brewfile: cask "someone/tap/figma" if OS.mac?",
          "app hex: away | origin Desktop | only Mac only, Work only | profile work | keep Brewfile: cask "hex" if OS.mac?",
          "app linear: listed | title Linear | about Plans things | homepage https://linear.app | origin Desktop | only Mac only | remove uninstall | keep Brewfile: cask "linear" if OS.mac?",
          "app teams: away | origin Desktop | only Not on test | keep Brewfile: cask "teams" if OS.mac?",
          "app zed: missing | origin Desktop | only Mac only | remove unlist | keep Brewfile: cask "zed" if OS.mac?",
          "tool anomalyco/tap/opentunnel: unlisted | remove uninstall | keep Brewfile: brew "anomalyco/tap/opentunnel"",
          "tool jq: elsewhere | only Linux only | remove uninstall | keep Brewfile: brew "jq"",
          "tool python: listed | origin Languages | remove uninstall | keep Brewfile: brew "python"",
          "tool someone/tap/podman: away | origin Languages | only Linux only | keep Brewfile: brew "someone/tap/podman"",
          "skill hex: ignored | about Read dictations. | keep: Another app installed this skill, so only that app can bring it back.",
          "skill improve: missing | note shadcn/improve | origin shadcn/improve | remove unlist | keep: Another app installed this skill, so only that app can bring it back.",
          "skill plan: away | only Work only | profile work | keep: Another app installed this skill, so only that app can bring it back.",
          "skill review: missing | note acme/plugins, for Codex. Claude Code has the plugin. | origin acme/plugins | remove unlist | keep: Another app installed this skill, so only that app can bring it back.",
          "skill rex: included | about Drives Rex. | note Comes with Rex | keep: Another app installed this skill, so only that app can bring it back.",
          "skill source: ignored | about Looks again. | note installed by src | keep: Another app installed this skill, so only that app can bring it back.",
          "skill tdd: listed | about Test first. | note mattpocock/skills, Codex only | origin mattpocock/skills | remove uninstall | keep agents.toml: [skills] tdd = "mattpocock/skills"",
          "skill tidy:sweep: included | title sweep | about Looks again. | note Comes with the plugin tidy | origin tidy | keep: Comes with tidy.",
          "skill t3-pstack:tdd: included | title tdd | about Another one. | note Comes with the plugin t3-pstack | origin t3-pstack | keep: Comes with t3-pstack.",
          "plugin extra@shop: unlisted | remove uninstall | keep agents.toml: [claude-plugins] "extra@shop" = "https://shop.git"",
          "plugin gone@acme: missing | note acme/plugins | remove unlist | keep agents.toml: [claude-plugins] "gone@acme" = "acme/plugins"",
          "plugin tidy@acme: listed | note acme/plugins | remove uninstall | keep agents.toml: [claude-plugins] "tidy@acme" = "acme/plugins"",
          "mcp both: listed | note both | remove uninstall | keep: To keep it, copy it into agents/mcp.toml.",
          "mcp half: missing | note half | remove unlist | keep: To keep it, copy it into agents/mcp.toml.",
          "mcp job: away | only Work only | profile work | keep: To keep it, copy it into agents/mcp.toml.",
          "mcp other: unlisted | note other | remove uninstall | keep: To keep it, copy it into agents/mcp.toml.",
          "mcp own: unlisted | note https://own?api_key=•••••• | remove uninstall | keep: To keep it, copy it into agents/mcp.toml.",
          "npm @acme/cli: away | only Work only | profile work | keep agents.toml: [npm] "@acme/cli" = """,
          "npm t3: elsewhere | note 0.1.5 | only Work only | profile work | remove uninstall | keep agents.toml: [npm] t3 = """,
          "npm wanted: missing | note Does things | remove unlist | keep agents.toml: [npm] wanted = """,
        ]
      `);
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("is the same on Linux, but for the apps", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine({ isMac: false });
      yield* fill(machine);
      const sections = yield* Inventory.use(
        (inventory) => inventory.sections
      ).pipe(Effect.provide(machine.layer));

      expect(
        lines(sections.filter(({ kind }) => kind === "app" || kind === "tool"))
      ).toMatchInlineSnapshot(`
        [
          "app figma: away | only Work only | profile work | keep Brewfile: cask "someone/tap/figma" if OS.mac?",
          "app hex: away | origin Desktop | only Mac only, Work only | profile work | keep Brewfile: cask "hex" if OS.mac?",
          "app linear: away | origin Desktop | only Mac only | keep Brewfile: cask "linear" if OS.mac?",
          "app teams: away | origin Desktop | only Not on test | keep Brewfile: cask "teams" if OS.mac?",
          "app zed: away | origin Desktop | only Mac only | keep Brewfile: cask "zed" if OS.mac?",
          "tool anomalyco/tap/opentunnel: unlisted | remove uninstall | keep Brewfile: brew "anomalyco/tap/opentunnel"",
          "tool jq: elsewhere | only Linux only | remove uninstall | keep Brewfile: brew "jq"",
          "tool python: listed | origin Languages | remove uninstall | keep Brewfile: brew "python"",
          "tool someone/tap/podman: away | origin Languages | only Linux only | keep Brewfile: brew "someone/tap/podman"",
        ]
      `);
      expect(lines(sections).filter((one) => one.startsWith("skill rex")))
        .toMatchInlineSnapshot(`
        [
          "skill rex: unlisted | keep: Another app installed this skill, so only that app can bring it back.",
        ]
      `);
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("something that can't be read", () => {
  it.effect("hides only its own kind", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine({
        answers: {
          "brew info --json=v2 --installed": "{",
          "vp list -g --json": undefined,
        },
      });
      yield* machine.write("~/.codex/config.toml", "= broken");
      const { otherApps, sections } = yield* Inventory.use(
        (inventory) => inventory.overview
      ).pipe(Effect.provide(machine.layer));

      expect(
        sections.map(
          ({ error, items }) => error?.split("\n")[0] ?? items.length
        )
      ).toMatchInlineSnapshot(`
        [
          3,
          3,
          4,
          0,
          "~/.codex/config.toml: Error: Invalid TOML document: unexpected end of key",
          "vp list -g --json: not here",
        ]
      `);
      expect(otherApps).toStrictEqual([]);
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("hides everything when it is agents.toml, and names it", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* machine.write("~/.config/mise/agents.toml", "= broken");
      const error = yield* Inventory.use(
        (inventory) => inventory.sections
      ).pipe(Effect.provide(machine.layer), Effect.flip);

      expect(error.message).toContain("agents.toml: Error");
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("still shows skills when a plugin's file is broken", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* machine.write("~/.claude/plugins/installed_plugins.json", "{");
      const { sections } = yield* Inventory.use(
        (inventory) => inventory.overview
      ).pipe(Effect.provide(machine.layer));
      const errors = sections.flatMap(({ error, kind }) =>
        error === null ? [] : [kind]
      );

      expect(errors).toStrictEqual(["skill", "plugin"]);
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("a machine without any lists", () => {
  const lists = [
    "Brewfile",
    "agents.toml",
    "agents/mcp.toml",
    "config.toml",
  ].map((name) => `~/.config/mise/${name}`);

  it.effect("shows what is installed, all of it undecided", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* Effect.forEach(lists, machine.remove);
      const { files, sections } = yield* Inventory.use(
        (inventory) => inventory.overview
      ).pipe(Effect.provide(machine.layer));

      expect(files).toStrictEqual([]);
      expect(sections.map(({ error }) => error)).toStrictEqual(
        sections.map(() => null)
      );
      expect(
        new Set(sections.flatMap(({ items }) => items.map((one) => one.state)))
      ).toStrictEqual(new Set(["unlisted", "included"]));
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("gets a list with the first thing to keep", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* machine.removeAll("~/.config/mise");
      yield* Effect.gen(function* () {
        const inventory = yield* Inventory;
        yield* inventory.keep({ kind: "tool", name: "jq" });
        yield* inventory.keep({ kind: "npm", name: "t3" });
      }).pipe(Effect.provide(machine.layer));

      expect(yield* machine.read(lists[0] ?? "")).toBe('brew "jq"\n');
      expect(yield* machine.read(lists[1] ?? "")).toBe('[npm]\nt3 = ""\n');
    }).pipe(Effect.provide(NodeServices.layer))
  );
});
