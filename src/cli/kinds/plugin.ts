import { Effect } from "effect";

import { Plugins } from "../agents/plugins.ts";
import { Lists } from "../lists/lists.ts";
import { agentsLine } from "../lists/toml.ts";
import { withoutNotes } from "./kind.ts";
import type { KindRules } from "./kind.ts";

/** Plugins of Claude Code. Their note is the repo of their marketplace. */
export const makePlugin = Effect.gen(function* () {
  const lists = yield* Lists;
  const plugins = yield* Plugins;

  return {
    find: Effect.gen(function* () {
      const { "claude-plugins": wanted } = yield* lists.agents;
      const folders = yield* plugins.folders;
      return { installed: withoutNotes(Object.keys(folders)), wanted };
    }),
    keepLine: (name) =>
      plugins
        .marketSource(name)
        .pipe(
          Effect.map((source) => agentsLine("claude-plugins", name, source))
        ),
    uninstall: (names) =>
      Effect.succeed(
        names.map((name) => [
          "claude",
          "plugin",
          "uninstall",
          "--scope",
          "user",
          name,
        ])
      ),
  } satisfies KindRules;
});
