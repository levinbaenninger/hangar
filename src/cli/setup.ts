import { Context, Effect, FileSystem, Layer, Option } from "effect";
import type { Stream } from "effect";

import type { Kind, TaskEvent } from "../shared/domain.ts";
import { claudeServer, makeInstalledServers } from "./agents/servers.ts";
import { Kinds } from "./kinds/kinds.ts";
import { Lists } from "./lists/lists.ts";
import { Network } from "./network/network.ts";
import { serveCommand } from "./network/tailscale.ts";
import { isThere } from "./system/files.ts";
import { Machine } from "./system/machine.ts";
import { Shell } from "./system/shell.ts";
import { asEvents } from "./system/tasks.ts";
import type { Run } from "./system/tasks.ts";
import { unreadable } from "./system/unreadable.ts";
import type { Unreadable } from "./system/unreadable.ts";

const pstackRepo = "https://github.com/chhoumann/t3-pstack.git";

/** One part of `dot apply` or `dot update`. A command that fails stops nothing. */
type Step = (run: Run) => Effect.Effect<void, Unreadable>;

/** Installs what is missing. It never uninstalls anything. */
export class Setup extends Context.Service<
  Setup,
  {
    readonly apply: Step;
    readonly update: Step;
    /** Runs `apply` without a terminal and reports what happens. */
    readonly events: Stream.Stream<TaskEvent, Unreadable>;
  }
>()("dot/cli/Setup") {
  static readonly layer = Layer.effect(
    Setup,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const kinds = yield* Kinds;
      const lists = yield* Lists;
      const machine = yield* Machine;
      const network = yield* Network;
      const servers = yield* makeInstalledServers;
      const shell = yield* Shell;

      const pstack = machine.at("~/.local/share/t3-pstack");
      const pstackInstaller = `${pstack}/tools/install.mjs`;

      const missing = (kind: Kind) =>
        kinds[kind].find.pipe(
          Effect.map(({ installed, wanted }) =>
            Object.keys(wanted).filter((name) => !(name in installed))
          )
        );
      const isMissing = (program: string) =>
        shell.which(program).pipe(Effect.map(Option.isNone));

      const applyDotfiles: Step = Effect.fnUntraced(function* (run) {
        // mise reads config.work.toml too on a machine for work.
        const profiles = yield* lists.profiles;
        const only = profiles.length > 0 ? ["-E", profiles.join(",")] : [];
        yield* run("mise", ...only, "dot", "apply", "--yes");
      });

      const installFromHomebrew: Step = Effect.fnUntraced(function* (run) {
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
      });

      const installAgents: Step = Effect.fnUntraced(function* (run) {
        if (yield* isMissing("claude")) {
          yield* run(
            "bash",
            "-c",
            "curl -fsSL https://claude.ai/install.sh | bash"
          );
        }
        // On a Mac it is an app from the Brewfile.
        if (!machine.isMac && (yield* isMissing("codex"))) {
          yield* run("vp", "add", "-g", "@openai/codex");
        }
      });

      const installNpmTools: Step = Effect.fnUntraced(function* (run) {
        for (const name of yield* missing("npm")) {
          yield* run("vp", "add", "-g", name);
        }
      });

      /** Claude Code finds a skill only in its own folder, so that gets a link. */
      const linkSkills = Effect.fnUntraced(
        function* (names: readonly string[]) {
          const folder = machine.at("~/.claude/skills");
          yield* fs.makeDirectory(folder, { recursive: true });
          for (const name of names) {
            const link = `${folder}/${name}`;
            const skill = machine.at(`~/.agents/skills/${name}`);
            if ((yield* isThere(fs, skill)) && !(yield* isThere(fs, link))) {
              // A dangling link is not found above, but is in the way.
              yield* fs.remove(link, { force: true });
              yield* fs.symlink(`../../.agents/skills/${name}`, link);
            }
          }
        },
        Effect.mapError(unreadable("Could not link the skills"))
      );

      const installSkills: Step = Effect.fnUntraced(function* (run) {
        const agents = yield* lists.agents;
        const bySource = Object.groupBy(
          yield* missing("skill"),
          (name) => agents.skills[name] ?? agents["codex-skills"][name] ?? ""
        );
        for (const [source, names = []] of Object.entries(bySource)) {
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
            ...names.flatMap((name) => ["--skill", name])
          );
        }
        yield* linkSkills(Object.keys(agents.skills));
      });

      const installPlugins: Step = Effect.fnUntraced(function* (run) {
        const { "claude-plugins": markets } = yield* lists.agents;
        for (const name of yield* missing("plugin")) {
          // Fails when Claude knows the marketplace already, which is fine.
          yield* shell
            .read("claude", "plugin", "marketplace", "add", markets[name] ?? "")
            .pipe(Effect.ignore);
          yield* run("claude", "plugin", "install", "--scope", "user", name);
        }
      });

      /** Codex gets its servers from mise, with the rest of its settings. */
      const setUpServers: Step = Effect.fnUntraced(function* (run) {
        const current = yield* servers.claude.pipe(
          Effect.orElseSucceed(() => ({}))
        );
        const installed = new Map(Object.entries(current));
        for (const [name, server] of Object.entries(yield* lists.mcp)) {
          const want = JSON.stringify(claudeServer(server));
          const have = installed.get(name);
          // Only touch servers that changed: adding one again resets its login.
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
      });

      const sharePorts: Step = Effect.fnUntraced(function* (run) {
        // Without Tailscale there is nothing to share, and no reason to fail.
        const shares = yield* network.missing.pipe(
          Effect.orElseSucceed(() => [])
        );
        for (const share of shares) {
          yield* run(...serveCommand(share));
        }
      });

      const installPstack: Step = Effect.fnUntraced(function* (run) {
        if (
          !(yield* isThere(fs, pstack)) &&
          (yield* run("git", "clone", "--depth", "1", pstackRepo, pstack))
        ) {
          yield* run("node", pstackInstaller, "update");
        }
      });

      /** In this order: later steps need programs and lists of earlier ones. */
      const steps = [
        applyDotfiles,
        installFromHomebrew,
        installAgents,
        installNpmTools,
        installSkills,
        installPlugins,
        setUpServers,
        sharePorts,
        installPstack,
      ];
      const apply = Effect.fn("Setup.apply")(function* (run: Run) {
        for (const step of steps) {
          yield* step(run);
        }
      });

      /** Only machines that got dot from its launcher have its source. */
      const updateDot: Step = Effect.fnUntraced(function* (run) {
        const source = machine.at("~/.local/share/dot/source");
        if (
          (yield* isThere(fs, source)) &&
          (yield* run("git", "-C", source, "pull", "--ff-only")) &&
          (yield* run("vp", "-C", source, "install"))
        ) {
          yield* run("vp", "-C", source, "run", "deploy");
        }
      });

      const updatePstack: Step = Effect.fnUntraced(function* (run) {
        if (
          (yield* isThere(fs, pstack)) &&
          (yield* run("git", "-C", pstack, "pull", "--ff-only"))
        ) {
          yield* run("node", pstackInstaller, "update");
        }
      });

      const update = Effect.fn("Setup.update")(function* (run: Run) {
        yield* run("npx", "-y", "skills@latest", "update", "--global", "--yes");
        yield* run("claude", "plugin", "marketplace", "update");
        const { "claude-plugins": plugins } = yield* lists.agents;
        for (const name of Object.keys(plugins)) {
          yield* run("claude", "plugin", "update", "--scope", "user", name);
        }
        yield* run("vp", "update", "-g");
        yield* updateDot(run);
        yield* updatePstack(run);
      });

      return Setup.of({ apply, events: asEvents(shell, apply), update });
    })
  );
}
