import { Effect, Schema } from "effect";

import { Lists } from "../lists/lists.ts";
import { agentsLine } from "../lists/toml.ts";
import { Shell, parseOutput } from "../system/shell.ts";
import type { KindRules } from "./kind.ts";

const Packages = Schema.Array(
  Schema.Struct({ name: Schema.String, version: Schema.String })
);

/** Global npm tools, which Vite+ manages. */
export const makeNpm = Effect.gen(function* () {
  const lists = yield* Lists;
  const shell = yield* Shell;

  return {
    find: Effect.gen(function* () {
      const { npm: wanted } = yield* lists.agents;
      const packages = yield* shell
        .read("vp", "list", "-g", "--json")
        .pipe(Effect.flatMap(parseOutput("vp list", Packages)));
      return {
        installed: Object.fromEntries(
          packages.map(({ name, version }) => [name, version])
        ),
        wanted,
      };
    }),
    keepLine: (name) => Effect.succeed(agentsLine("npm", name, "")),
    uninstall: (names) =>
      Effect.succeed(names.map((name) => ["vp", "remove", "-g", name])),
  } satisfies KindRules;
});
