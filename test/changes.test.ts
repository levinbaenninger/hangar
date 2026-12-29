import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Ref, Stream } from "effect";

import { mask } from "../src/cli/agents/secrets.ts";
import { Changes } from "../src/cli/changes.ts";
import { Contents } from "../src/cli/contents.ts";
import { pickCask } from "../src/cli/homebrew/matching.ts";
import { hurdleOf, wayOf } from "../src/cli/homebrew/takeover.ts";
import { Inventory } from "../src/cli/inventory.ts";
import { Apps } from "../src/cli/mac/apps.ts";
import { Permission } from "../src/cli/mac/permission.ts";
import { Shell } from "../src/cli/system/shell.ts";
import { asEvents } from "../src/cli/system/tasks.ts";
import type { ItemKey, Kind } from "../src/shared/domain.ts";
import { addPluginFolder, cask, makeMachine, packageCask } from "./fixture.ts";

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
      const machine = yield* makeMachine();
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
      const machine = yield* makeMachine();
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
      const machine = yield* makeMachine();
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
      const machine = yield* makeMachine();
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

  it.effect("asks the program that installed a thing", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* machine.write(
        "~/.codex/config.toml",
        '[mcp_servers.paper]\ncommand = "paper"\n[mcp_servers.other]\ncommand = "x"\n'
      );
      yield* machine.write(
        "~/.claude/plugins/installed_plugins.json",
        JSON.stringify({ plugins: { "tidy@acme": [{ installPath: "/x" }] } })
      );
      const error = yield* remove(
        { kind: "npm", name: "t3" },
        { kind: "plugin", name: "tidy@acme" },
        { kind: "mcp", name: "paper" },
        { kind: "mcp", name: "other" },
        { kind: "tool", name: "jq" }
      ).pipe(Effect.provide(machine.layer));

      expect(error).toBe(
        "Still installed, and still on its list: t3, tidy@acme, paper, other, jq."
      );
      expect(yield* machine.commands).toStrictEqual([
        "vp remove -g t3",
        "claude plugin uninstall --scope user tidy@acme",
        "claude mcp remove --scope user paper",
        "codex mcp remove paper",
        "codex mcp remove other",
        "brew uninstall --formula jq",
      ]);
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("forgets that something was ignored once it is gone", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const agents = yield* machine.read(agentsList);
      const error = yield* Effect.gen(function* () {
        const inventory = yield* Inventory;
        yield* inventory.ignore({ kind: "app", name: "figma" });
        return yield* remove({ kind: "app", name: "figma" });
      }).pipe(Effect.provide(machine.layer));

      expect(error).toBe("");
      expect(yield* machine.read(agentsList)).toBe(agents);
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect.each([
    ["app", "made-up --force"],
    ["skill", "hex"],
    ["skill", "t3-pstack:tdd"],
  ] as const satisfies [Kind, string][])("refuses %s %s", ([kind, name]) =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* addPluginFolder(machine);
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
      const machine = yield* makeMachine();
      yield* addPluginFolder(machine);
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
      const machine = yield* makeMachine();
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

  it.effect("runs the installer of one that has no app to adopt", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* Effect.gen(function* () {
        const changes = yield* Changes;
        const apps = yield* Apps;
        const shell = yield* Shell;
        const { cask: zoom } =
          (yield* apps.others).find(({ name }) => name === "Zoom") ?? {};

        expect(zoom).toMatchObject({ name: "zoom", needsTerminal: true });

        yield* asEvents(shell, (run) => changes.move(["Zoom"], run)).pipe(
          Stream.runDrain
        );
      }).pipe(Effect.provide(machine.layer));

      expect(yield* Ref.get(machine.ran)).toStrictEqual([
        "brew install --cask zoom",
      ]);
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("stops before Homebrew starts when macOS would not allow it", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const error = yield* Permission.use((permission) =>
        permission.toChange([
          "/Applications/Fine.app",
          "/Applications/Locked.app",
        ])
      ).pipe(Effect.provide(machine.layer), Effect.flip);

      expect(error.app).toBe("My Terminal");
      expect(error.message).toContain("change Locked");
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("refuses an app that only has the same name", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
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
    const app = { bundleId: "com.a", file: "A.app" };

    expect(pickCask([beta, stable], [], app)).toBe(stable);
    expect(pickCask([beta], [], app)).toBe(beta);
    expect(pickCask([stable, twin], [], app)).toBeUndefined();
    expect(pickCask([stable], [], { ...app, bundleId: "" })).toBeUndefined();
  });

  it("accepts the only cask of that name from the same vendor", () => {
    const pi = cask("pi", "Pi.app", "com.pi.Old Name");
    const app = { bundleId: "com.pi.imager", file: "Pi.app" };

    expect(pickCask([pi], [], app)).toBe(pi);
    expect(
      pickCask([pi], [], { ...app, bundleId: "com.pine.x" })
    ).toBeUndefined();
  });

  it("finds the installer that brought an app", () => {
    const zoom = packageCask("zoom", "com.zoom");
    const admins = packageCask("zoom-for-it-admins", "com.zoom");
    const other = packageCask("zoomer", "com.zoomer");
    const app = { bundleId: "com.zoom", file: "zoom.us.app" };

    expect(pickCask([], [admins, other, zoom], app)).toBe(zoom);
    expect(pickCask([], [other], app)).toBeUndefined();
  });

  it("names the successor of a discontinued app", () => {
    const old = {
      ...cask("codex-app", "Codex.app", "com.codex"),
      deprecated: true,
      deprecation_replacement_cask: "chatgpt",
    };
    const app = { bundleId: "com.codex", file: "Codex.app" };
    const installed = {
      ...app,
      isFromStore: false,
      path: "/Applications/Codex.app",
      version: "1",
    };

    expect(pickCask([old], [], app)).toBe(old);
    expect(
      hurdleOf(old, installed, "/Applications", new Set(["chatgpt"]))
    ).toContain("chatgpt replaces it, and you have that already");
  });

  it.each([
    [true, "1.0", "/Applications", null],
    [false, "2.0", "/Applications", null],
    [false, "1.0", "/Applications", null],
    [false, "3.0", "/Applications", "older version 2.0"],
    [false, "v2.0 (7)", "/Applications", null],
    [true, "2.0", "/Users/me/Applications", "second copy"],
  ] as const)(
    "with updates %s, version %s in %s: %s",
    (updates, version, folder, expected) => {
      const hurdle = hurdleOf(
        { ...cask("a", "A.app", "com.a"), auto_updates: updates },
        {
          bundleId: "com.a",
          file: "A.app",
          isFromStore: false,
          path: `${folder}/A.app`,
          version,
        },
        "/Applications"
      );

      expect(hurdle ?? "").toContain(expected ?? "");
      expect(hurdle === null).toBe(expected === null);
    }
  );

  it.each([
    ["1.0", false, "replace", false],
    ["2.0", false, "adopt", false],
    ["2.0", true, "replace", true],
  ] as const)(
    "version %s, from the App Store %s: %s",
    (version, isFromStore, way, needsTerminal) => {
      const installed = {
        bundleId: "com.a",
        file: "A.app",
        isFromStore,
        path: "/Applications/A.app",
        version,
      };

      const manual = { ...cask("a", "A.app", "com.a"), auto_updates: false };

      expect(wayOf(manual, installed)).toMatchObject({
        needsTerminal,
        way,
      });
      expect(wayOf(packageCask("a", "com.a"), installed)).toMatchObject({
        needsTerminal: true,
        way: "install",
      });
    }
  );

  it("does not swap an App Store app for one that starts from scratch", () => {
    const drive = packageCask("drive", "com.drive");
    const installed = {
      bundleId: "com.drive-mac",
      file: "Drive.app",
      isFromStore: true,
      path: "/Applications/Drive.app",
      version: "1.0",
    };

    expect(hurdleOf(drive, installed, "/Applications")).toContain("own data");
    expect(
      hurdleOf(drive, { ...installed, bundleId: "com.drive" }, "/Applications")
    ).toBeNull();
  });

  it("leaves apps to the program that installs and updates them", () => {
    const reader = packageCask("reader", "com.adobe.reader");
    const installed = {
      bundleId: "com.adobe.reader",
      file: "Reader.app",
      isFromStore: false,
      path: "/Applications/Reader.app",
      version: "1.0",
    };
    const hurdle = (...present: string[]) =>
      hurdleOf(reader, installed, "/Applications", new Set(present));

    expect(hurdle()).toBeNull();
    expect(hurdle("adobe-creative-cloud")).toContain("Creative Cloud");
  });
});

describe("looking into a file or skill", () => {
  it.effect("shows tracked files and what is in a skill", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* addPluginFolder(machine);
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

  it.effect("shows an MCP server in every file it is set up in", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* machine.write(
        "~/.codex/config.toml",
        'model = "private"\n[mcp_servers.paper]\ncommand = "paper"\nstartup_timeout_sec = 9\n'
      );
      const read = (path: string) =>
        Contents.use((contents) =>
          contents.read({ name: "paper", path, type: "mcp" })
        ).pipe(Effect.provide(machine.layer));
      const first = yield* read("");
      const codex = yield* read("~/.codex/config.toml");

      expect(first.files).toStrictEqual([
        "~/.claude.json",
        "~/.codex/config.toml",
      ]);
      expect(first.text).toContain('"command": "paper"');
      expect(codex.text).toContain("startup_timeout_sec = 9");
      expect(codex.text).not.toContain("private");
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("hides them in the lists too", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* machine.write(
        "~/.config/mise/agents/mcp.toml",
        '[mcp_servers.x]\ncommand = "x"\nargs = ["--api-key", "abc", "--fast"]\n'
      );
      const sections = yield* Inventory.use(
        (inventory) => inventory.sections
      ).pipe(Effect.provide(machine.layer));
      const server = sections
        .flatMap((section) => section.items)
        .find(({ kind, name }) => kind === "mcp" && name === "x");

      expect(server?.note).toBe("x --api-key •••••• --fast");
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it("hides the secrets of an MCP server, and only those", () => {
    expect(
      mask({
        args: ["--api-key", "abc", "--token=abc", "--port", "80"],
        bearer_token_env_var: "MY_TOKEN",
        env: { API_KEY: "abc", MODE: "fast" },
        env_vars: ["MY_TOKEN"],
        headers: { "X-Anything": "abc" },
        url: "https://me:abc@x.dev/mcp?key=abc&mode=fast",
      })
    ).toStrictEqual({
      args: ["--api-key", "••••••", "--token=••••••", "--port", "80"],
      bearer_token_env_var: "MY_TOKEN",
      env: { API_KEY: "••••••", MODE: "fast" },
      env_vars: ["MY_TOKEN"],
      headers: { "X-Anything": "••••••" },
      url: "https://me:••••••@x.dev/mcp?key=••••••&mode=fast",
    });
  });

  it.effect.each([
    ["mcp", "__proto__", ""],
    ["file", "~/.ssh/id_ed25519", ""],
    ["skill", "tdd", "../../.skill-lock.json"],
    ["skill", "../..", ""],
    ["plugin", "nope", ""],
  ] as const)("does not show %s %s %s", ([type, name, path]) =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const error = yield* Contents.use((contents) =>
        contents.read({ name, path, type })
      ).pipe(Effect.provide(machine.layer), Effect.flip);

      expect(error.message).toContain("not here");
    }).pipe(Effect.provide(NodeServices.layer))
  );
});
