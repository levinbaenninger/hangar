import { NodeServices } from "@effect/platform-node";
import { Effect, FileSystem, Layer, Ref, Stream } from "effect";
import type { PlatformError } from "effect/PlatformError";

import { Skills } from "../src/cli/agents/skills.ts";
import { Changes } from "../src/cli/changes.ts";
import { Contents } from "../src/cli/contents.ts";
import { Casks } from "../src/cli/homebrew/casks.ts";
import { Inventory } from "../src/cli/inventory.ts";
import { Lists } from "../src/cli/lists/lists.ts";
import { Permission } from "../src/cli/mac/permission.ts";
import { Network } from "../src/cli/network/network.ts";
import { Setup } from "../src/cli/setup.ts";
import { Sync } from "../src/cli/sync.ts";
import { Machine } from "../src/cli/system/machine.ts";
import { Shell, Unreadable, describe } from "../src/cli/system/shell.ts";

const brewfile = `# Languages
brew "python" # runs things

# Desktop
cask "linear" if OS.mac?
cask "zed" if OS.mac?
`;

const agents = `# What the AI agents have.
[skills]
improve = "shadcn/improve"

# Codex only
[codex-skills]
tdd = "mattpocock/skills"

[claude-plugins]

[npm]

[ignore]
source = "installed by src"
`;

const skill = (about: string) => `---\nname: x\ndescription: ${about}\n---\n`;

const node = (name: string, online: boolean, ip: string) => ({
  DNSName: `${name}.tail1.ts.net.`,
  KeyExpiry: "1970-01-11T00:00:00Z",
  LastSeen: "0001-01-01T00:00:00Z",
  OS: "linux",
  Online: online,
  TailscaleIPs: [ip],
});

/** An entry of Homebrew's list of apps. */
export const cask = (token: string, app: string, bundleId: string) => ({
  artifacts: [{ app: [app] }, { uninstall: [{ quit: bundleId }] }] as Record<
    string,
    unknown
  >[],
  auto_updates: true,
  deprecated: false,
  desc: null,
  disabled: false,
  homepage: "https://example.com",
  token,
  version: "2.0,1",
});

/** One that runs an installer, and only mentions the app. */
export const packageCask = (token: string, bundleId: string) => ({
  ...cask(token, "", bundleId),
  artifacts: [
    { uninstall: [{ quit: bundleId }] },
    { pkg: [`${token}.pkg`] },
  ] as Record<string, unknown>[],
});

/** What the fake machine answers. A command that is not here fails. */
const answers: Record<string, string> = {
  "brew info --json=v2 --installed": JSON.stringify({
    casks: [
      {
        artifacts: [{ app: ["Linear.app"] }],
        desc: "Plans things",
        full_token: "linear",
        homepage: "https://linear.app",
        name: ["Linear"],
        token: "linear",
      },
      {
        artifacts: [],
        desc: null,
        full_token: "someone/tap/figma",
        homepage: null,
        name: ["Figma"],
        token: "figma",
      },
    ],
    formulae: [],
  }),
  "brew leaves --installed-on-request":
    "python@3.15\njq\nanomalyco/tap/opentunnel\n",
  "lsof -a -p 7,8 -d cwd -Fpn": "p7\nfcwd\nn/code/facet\np8\nfcwd\nn/\n",
  "lsof -nP -iTCP -sTCP:LISTEN -Fpn":
    "p7\nf1\nn127.0.0.1:5173\nf2\nn[::1]:5173\np8\nf1\nn*:3773\n",
  "pgrep -f mise dot watch": "1",
  "ps -o pid=,comm= -p 7,8":
    "    7 /opt/bin/node\n    8 /Applications/T3 Code.app/Contents/MacOS/T3 Code\n",
  "tailscale debug prefs": JSON.stringify({
    CorpDNS: true,
    ExitNodeAllowLANAccess: true,
    ExitNodeID: "",
    OperatorUser: null,
    RouteAll: true,
  }),
  "tailscale serve status --json": JSON.stringify({
    TCP: { "443": { HTTPS: true } },
    Web: {
      "mac.tail1.ts.net:443": {
        Handlers: { "/": { Proxy: "http://127.0.0.1:3773" } },
      },
    },
  }),
  "tailscale status --json": JSON.stringify({
    BackendState: "Running",
    Health: [],
    Peer: { a: node("server", true, "100.0.0.2") },
    Self: node("mac", true, "100.0.0.1"),
  }),
  "vp list -g --json": JSON.stringify([{ name: "t3", version: "0.1.5" }]),
};

/** How the fake machine differs from a Mac that has every program. */
interface Differences {
  /** Other answers than usual. Undefined is for a command that fails. */
  readonly answers?: Readonly<Record<string, string | undefined>>;
  readonly isMac?: boolean;
  /** Programs that are not installed. */
  readonly without?: readonly string[];
}

const answer = (command: string) => {
  if (command.startsWith("brew bundle list --cask")) {
    return "linear\nzed\n";
  }
  if (command.startsWith("brew bundle list --formula")) {
    return "python\n";
  }
  if (command.startsWith("plutil -extract CFBundleIdentifier")) {
    const app =
      /(?<name>Rex|Zoom)\.app/u.exec(command)?.groups?.name ?? "other";
    return `com.${app.toLowerCase()}\n`;
  }
  if (command.startsWith("plutil")) {
    return "1.0\n";
  }
  if (/^(?:rm|touch) /u.test(command)) {
    return command.includes("Locked.app") ? undefined : "";
  }
  if (command.startsWith("mdfind")) {
    return "/Applications/My Terminal.app\n";
  }
  if (command.startsWith("git -C")) {
    return "";
  }
  return answers[command];
};

/** What a command leaves behind on the fake machine, and whether it worked. */
type Effects = (command: string) => Effect.Effect<boolean>;

/** It writes down what it was asked to run, and does little else. */
const makeShell = (
  home: string,
  ran: Ref.Ref<readonly string[]>,
  effects: Effects,
  { answers: others = {}, without = [] }: Differences
) =>
  Shell.of({
    attached: (...command) =>
      Ref.update(ran, (all) => [...all, describe(command)]).pipe(
        Effect.as(true)
      ),
    lines: (...command) =>
      Stream.fromEffect(
        Ref.update(ran, (all) => [...all, describe(command)]).pipe(
          Effect.andThen(effects(describe(command)))
        )
      ).pipe(
        Stream.flatMap((worked) =>
          worked ? Stream.make("done", true) : Stream.make("no luck", false)
        )
      ),
    read: (...command) => {
      if (command.includes("serve") && !command.includes("status")) {
        return Ref.update(ran, (all) => [...all, describe(command)]).pipe(
          Effect.as("")
        );
      }
      const asked = describe(command);
      const found = asked in others ? others[asked] : answer(asked);
      return found === undefined
        ? Effect.fail(
            new Unreadable({
              message: `${describe(command)}: ${command[0] === "touch" ? "Operation not permitted" : "not here"}`,
            })
          )
        : Effect.succeed(found);
    },
    which: (program) =>
      without.includes(program)
        ? Effect.succeedNone
        : Effect.succeedSome(`${home}/brew/bin/${program}`),
  });

/** A plugin that Claude doesn't list, because T3 Code loads it. */
export const addPstack = Effect.fnUntraced(function* (machine: {
  readonly write: (
    path: string,
    content: string
  ) => Effect.Effect<void, PlatformError>;
}) {
  const folder = "~/.local/share/t3-pstack/plugin";
  yield* machine.write(
    `${folder}/.claude-plugin/plugin.json`,
    JSON.stringify({ name: "t3-pstack" })
  );
  yield* machine.write(`${folder}/skills/tdd/SKILL.md`, skill("Another one."));
});

/** A home folder with a few apps, tools and skills, and commands that only pretend. */
export const makeMachine = (differences: Differences = {}) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const home = yield* fs.makeTempDirectoryScoped({ prefix: "dot-test-" });
    const at = (path: string) =>
      path.startsWith("~/") ? `${home}/${path.slice(2)}` : path;
    const write = (path: string, content: string) =>
      fs
        .makeDirectory(at(path).slice(0, at(path).lastIndexOf("/")), {
          recursive: true,
        })
        .pipe(Effect.andThen(fs.writeFileString(at(path), content)));
    yield* write("~/.config/mise/Brewfile", brewfile);
    yield* write("~/.config/mise/agents.toml", agents);
    yield* write(
      "~/.config/mise/agents/mcp.toml",
      '[mcp_servers.mdn]\nurl = "https://mdn"\n'
    );
    yield* write(
      "~/.config/mise/config.toml",
      '[dotfiles]\n"~/.zshrc" = { mode = "track" }\n"~/x" = "y"\n'
    );
    yield* write("~/.agents/skills/tdd/SKILL.md", skill("Test first."));
    yield* write("~/.agents/skills/hex/SKILL.md", skill('"Read dictations."'));
    yield* write(
      "~/.agents/.skill-lock.json",
      JSON.stringify({ skills: { tdd: { source: "mattpocock/skills" } } })
    );
    yield* write(
      "~/.claude.json",
      JSON.stringify({
        mcpServers: { paper: { command: "paper", type: "stdio" } },
      })
    );
    yield* write("~/Shared/Linear.app/Contents/Info.plist", "");
    yield* write("~/Shared/Rex.app/Contents/Info.plist", "");
    yield* write("~/Shared/Steam.app/Contents/Info.plist", "");
    yield* write("~/Shared/Zoom.app/Contents/Info.plist", "");
    yield* write(
      "~/.cache/dot/casks.json",
      JSON.stringify([
        cask("rex", "Rex.app", "com.rex"),
        cask("rex@beta", "Rex.app", "com.rex"),
        cask("steam", "Steam.app", "com.valve"),
        packageCask("zoom", "com.zoom"),
        packageCask("zoom-for-it-admins", "com.zoom"),
      ])
    );
    yield* write("~/.agents/skills/rex/SKILL.md", skill("Drives Rex."));
    yield* write("~/.zshrc", "# mine\nalias ll=ls\n");
    yield* write("~/brew/Cellar/python@3.15/3.15.3/bin/python3", "");
    yield* fs.makeDirectory(at("~/brew/opt"));
    yield* fs.symlink("../Cellar/python@3.15/3.15.3", at("~/brew/opt/python"));
    yield* fs.makeDirectory(at("~/brew/Caskroom/linear"), { recursive: true });
    yield* fs.symlink("linear", at("~/brew/Caskroom/linear-linear"));
    yield* fs.makeDirectory(at("~/brew/Caskroom/figma"));

    /** brew refuses to remove python, and no repo has what the lists want. */
    const effects = Effect.fnUntraced(function* (command: string) {
      const words = command.split(" ");
      const last = words.at(-1) ?? "";
      if (command.startsWith("brew uninstall --cask")) {
        yield* fs.remove(at(`~/brew/Caskroom/${last}`), { recursive: true });
      }
      if (command.startsWith("brew install --cask")) {
        yield* fs.makeDirectory(at(`~/brew/Caskroom/${last}`));
      }
      if (command.includes("skills@latest remove")) {
        yield* fs.remove(at("~/.agents/skills/tdd"), { recursive: true });
      }
      return !command.includes("skills@latest add") && last !== "python";
    }, Effect.orDie);

    const ran = yield* Ref.make<readonly string[]>([]);
    const base = Layer.mergeAll(
      Layer.succeed(
        Machine,
        Machine.of({
          appFolders: { own: at("~/Applications"), shared: at("~/Shared") },
          at,
          bins: [],
          home,
          host: "test",
          isMac: differences.isMac ?? true,
          interop: "",
          standIns: {},
          startedBy: "com.example.terminal",
        })
      ),
      Layer.succeed(Shell, makeShell(home, ran, effects, differences))
    );
    const layer = Layer.mergeAll(
      Setup.layer,
      Changes.layer,
      Contents.layer
    ).pipe(
      Layer.provideMerge(Permission.layer),
      Layer.provideMerge(Layer.mergeAll(Inventory.layer, Network.layer)),
      Layer.provideMerge(
        Layer.mergeAll(Lists.layer, Sync.layer, Skills.layer, Casks.layer)
      ),
      Layer.provideMerge(base),
      Layer.provideMerge(NodeServices.layer)
    );
    const read = (path: string) => fs.readFileString(at(path));
    const remove = (path: string) => fs.remove(at(path));
    /** The commands it was asked to run, with `~` for its home folder. */
    const commands = Ref.get(ran).pipe(
      Effect.map((all) => all.map((command) => command.replaceAll(home, "~")))
    );
    return { at, commands, layer, ran, read, remove, write };
  });
