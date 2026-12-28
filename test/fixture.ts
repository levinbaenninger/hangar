import { NodeServices } from "@effect/platform-node";
import { Effect, FileSystem, Layer, Ref, Stream } from "effect";

import { Inventory } from "../src/cli/inventory.ts";
import { Lists } from "../src/cli/lists.ts";
import { Machine } from "../src/cli/machine.ts";
import { Setup } from "../src/cli/setup.ts";
import { Shell, Unreadable, describe } from "../src/cli/shell.ts";
import { Sync } from "../src/cli/sync.ts";

const brewfile = `brew "python" # runs things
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

/** What the fake machine answers. A command that is not here fails. */
const answers: Record<string, string> = {
  "brew leaves --installed-on-request":
    "python@3.15\njq\nanomalyco/tap/opentunnel\n",
  "pgrep -f mise dot watch": "1",
  "vp list -g --json": JSON.stringify([{ name: "t3", version: "0.1.5" }]),
};

const answer = (command: string) => {
  if (command.startsWith("brew bundle list --cask")) {
    return "linear\nzed\n";
  }
  if (command.startsWith("brew bundle list --formula")) {
    return "python\n";
  }
  if (command.startsWith("git -C")) {
    return "";
  }
  return answers[command];
};

/** Installs nothing: it writes down what it was asked to run. */
export const makeShell = (home: string, ran: Ref.Ref<readonly string[]>) =>
  Shell.of({
    attached: (...command) =>
      Ref.update(ran, (all) => [...all, describe(command)]).pipe(
        Effect.as(true)
      ),
    lines: (...command) =>
      Stream.fromEffect(
        Ref.update(ran, (all) => [...all, describe(command)])
      ).pipe(
        Stream.flatMap(() =>
          command[0] === "npx"
            ? Stream.make("no such repo", false)
            : Stream.make("done", true)
        )
      ),
    read: (...command) => {
      const found = answer(describe(command));
      return found === undefined
        ? Effect.fail(
            new Unreadable({ message: `${describe(command)}: not here` })
          )
        : Effect.succeed(found);
    },
    which: (program) => Effect.succeedSome(`${home}/brew/bin/${program}`),
  });

/** A home folder with a few apps, tools and skills, and commands that only pretend. */
export const makeMachine = Effect.gen(function* () {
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
  yield* write("~/brew/Cellar/python@3.15/3.15.3/bin/python3", "");
  yield* fs.makeDirectory(at("~/brew/opt"));
  yield* fs.symlink("../Cellar/python@3.15/3.15.3", at("~/brew/opt/python"));
  yield* fs.makeDirectory(at("~/brew/Caskroom/linear"), { recursive: true });
  yield* fs.symlink("linear", at("~/brew/Caskroom/linear-linear"));
  yield* fs.makeDirectory(at("~/brew/Caskroom/figma"));

  const ran = yield* Ref.make<readonly string[]>([]);
  const base = Layer.mergeAll(
    Layer.succeed(
      Machine,
      Machine.of({ at, bins: [], home, host: "test", isMac: true })
    ),
    Layer.succeed(Shell, makeShell(home, ran))
  );
  const layer = Setup.layer.pipe(
    Layer.provideMerge(Inventory.layer),
    Layer.provideMerge(Layer.mergeAll(Lists.layer, Sync.layer)),
    Layer.provideMerge(base),
    Layer.provideMerge(NodeServices.layer)
  );
  const read = (path: string) => fs.readFileString(at(path));
  return { layer, ran, read, write };
});
