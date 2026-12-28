import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Queue,
  Ref,
  Schema,
  Stream,
} from "effect";

import type { SetupEvent } from "../shared/domain.ts";
import { Inventory, claudeServer } from "./inventory.ts";
import { Lists, McpServer } from "./lists.ts";
import { Machine } from "./machine.ts";
import { Network } from "./network.ts";
import { Shell, Unreadable, describe } from "./shell.ts";

type Command = readonly [program: string, ...args: string[]];
/** Runs one step and says whether it worked. */
type Run = (...command: Command) => Effect.Effect<boolean>;

const pstackRepo = "https://github.com/chhoumann/t3-pstack.git";

/** Installs what is missing. It never uninstalls anything. */
export class Setup extends Context.Service<
  Setup,
  {
    readonly apply: (run: Run) => Effect.Effect<void, Unreadable>;
    readonly update: (run: Run) => Effect.Effect<void, Unreadable>;
    /** Runs `apply` without a terminal and reports what happens. */
    readonly events: Stream.Stream<SetupEvent, Unreadable>;
  }
>()("dot/cli/Setup") {
  static readonly layer = Layer.effect(
    Setup,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const inventory = yield* Inventory;
      const lists = yield* Lists;
      const machine = yield* Machine;
      const network = yield* Network;
      const shell = yield* Shell;

      const pstack = machine.at("~/.local/share/t3-pstack");
      const pstackInstaller = `${pstack}/tools/install.mjs`;
      const exists = (file: string) =>
        fs.exists(file).pipe(Effect.orElseSucceed(() => false));

      const missing = (kind: Parameters<typeof inventory.find>[0]) =>
        inventory
          .find(kind)
          .pipe(
            Effect.map(({ installed, wanted }) =>
              Object.keys(wanted).filter((name) => !(name in installed))
            )
          );

      const linkSkills = Effect.fnUntraced(function* (
        names: readonly string[]
      ) {
        const folder = machine.at("~/.claude/skills");
        yield* fs.makeDirectory(folder, { recursive: true });
        for (const name of names) {
          const link = `${folder}/${name}`;
          const installed = yield* exists(
            machine.at(`~/.agents/skills/${name}`)
          );
          if (installed && !(yield* exists(link))) {
            // A dangling link is not found above, but is in the way.
            yield* fs.remove(link, { force: true });
            yield* fs.symlink(`../../.agents/skills/${name}`, link);
          }
        }
      });

      const claudeServers = Schema.fromJsonString(
        Schema.Struct({
          mcpServers: Schema.optionalKey(
            Schema.Record(Schema.String, McpServer)
          ),
        })
      );

      const apply = Effect.fn("Setup.apply")(function* (run: Run) {
        yield* run("mise", "dot", "apply", "--yes");
        if (
          (yield* missing("tool")).length > 0 ||
          (yield* missing("app")).length > 0
        ) {
          yield* run(
            "brew",
            "bundle",
            "install",
            "--no-upgrade",
            `--file=${lists.brewfile}`
          );
        }
        if (Option.isNone(yield* shell.which("claude"))) {
          yield* run(
            "bash",
            "-c",
            "curl -fsSL https://claude.ai/install.sh | bash"
          );
        }

        const agents = yield* lists.agents;
        for (const name of yield* missing("npm")) {
          yield* run("vp", "add", "-g", name);
        }

        const bySource = Object.groupBy(
          yield* missing("skill"),
          (name) => agents.skills[name] ?? agents["codex-skills"][name] ?? ""
        );
        for (const [source, names = []] of Object.entries(bySource)) {
          const skills = names.flatMap((name) => ["--skill", name]);
          yield* run(
            "npx",
            "-y",
            "skills@latest",
            "add",
            source,
            "--global",
            "--agent",
            "codex",
            "--yes",
            ...skills
          );
        }
        yield* linkSkills(Object.keys(agents.skills)).pipe(
          Effect.mapError(
            (error) =>
              new Unreadable({
                message: `Could not link the skills: ${error.message}`,
              })
          )
        );

        for (const name of yield* missing("plugin")) {
          const market = agents["claude-plugins"][name] ?? "";
          // Fails when Claude knows the marketplace already, which is fine.
          yield* shell
            .read("claude", "plugin", "marketplace", "add", market)
            .pipe(Effect.ignore);
          yield* run("claude", "plugin", "install", "--scope", "user", name);
        }

        // Only touch servers that changed: adding one again resets its login.
        const { mcpServers: current = {} } = yield* fs
          .readFileString(machine.at("~/.claude.json"))
          .pipe(
            Effect.flatMap(Schema.decodeEffect(claudeServers)),
            Effect.orElseSucceed((): typeof claudeServers.Type => ({}))
          );
        for (const [name, server] of Object.entries(yield* lists.mcp)) {
          const want = JSON.stringify(claudeServer(server));
          const have = current[name];
          if (have && JSON.stringify(claudeServer(have)) === want) {
            continue;
          }
          if (have) {
            yield* run("claude", "mcp", "remove", "--scope", "user", name);
          }
          yield* run(
            "claude",
            "mcp",
            "add-json",
            "--scope",
            "user",
            name,
            want
          );
        }

        // Without Tailscale there is nothing to share, and no reason to fail.
        const shares = yield* network.missing.pipe(
          Effect.orElseSucceed(() => [])
        );
        for (const { port, protocol } of shares) {
          yield* run(
            "tailscale",
            "serve",
            "--yes",
            "--bg",
            `--${protocol}=${port}`,
            String(port)
          );
        }

        if (
          !(yield* exists(pstack)) &&
          (yield* run("git", "clone", "--depth", "1", pstackRepo, pstack))
        ) {
          yield* run("node", pstackInstaller, "update");
        }
      });

      const update = Effect.fn("Setup.update")(function* (run: Run) {
        yield* run("npx", "-y", "skills@latest", "update", "--global", "--yes");
        yield* run("claude", "plugin", "marketplace", "update");
        const agents = yield* lists.agents;
        for (const name of Object.keys(agents["claude-plugins"])) {
          yield* run("claude", "plugin", "update", "--scope", "user", name);
        }
        yield* run("vp", "update", "-g");
        // Only machines that got dot from its launcher have the source here.
        const source = machine.at("~/.local/share/dot/source");
        if (
          (yield* exists(source)) &&
          (yield* run("git", "-C", source, "pull", "--ff-only")) &&
          (yield* run("vp", "-C", source, "install"))
        ) {
          yield* run("vp", "-C", source, "run", "deploy");
        }
        if (
          (yield* exists(pstack)) &&
          (yield* run("git", "-C", pstack, "pull", "--ff-only"))
        ) {
          yield* run("node", pstackInstaller, "update");
        }
      });

      const events = Stream.callback<SetupEvent, Unreadable>(
        Effect.fnUntraced(function* (queue) {
          const failed = yield* Ref.make<readonly string[]>([]);
          const run: Run = Effect.fnUntraced(function* (...command) {
            const text = describe(command);
            yield* Queue.offer(queue, { _tag: "Started", command: text });
            const worked = yield* shell.lines(...command).pipe(
              Stream.runFoldEffect(
                () => false,
                (last, line) =>
                  typeof line === "boolean"
                    ? Effect.succeed(line)
                    : Queue.offer(queue, { _tag: "Output", line }).pipe(
                        Effect.as(last)
                      )
              )
            );
            if (!worked) {
              yield* Ref.update(failed, (all) => [...all, text]);
              yield* Queue.offer(queue, { _tag: "Failed", command: text });
            }
            return worked;
          });
          yield* apply(run);
          yield* Queue.offer(queue, {
            _tag: "Finished",
            failed: yield* Ref.get(failed),
          });
          yield* Queue.end(queue);
        })
      );

      return Setup.of({ apply, events, update });
    })
  );
}
