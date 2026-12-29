import { Context, Effect, Layer, Path, Schema } from "effect";

import { Lists } from "../lists/lists.ts";
import { makeReadData } from "../system/data.ts";
import { Machine } from "../system/machine.ts";
import type { Unreadable } from "../system/unreadable.ts";
import { makeFindSkills } from "./skills.ts";

const Installed = Schema.Struct({
  plugins: Schema.Record(
    Schema.String,
    Schema.Array(Schema.Struct({ installPath: Schema.String }))
  ),
});
const PluginJson = Schema.Struct({
  name: Schema.String,
  skills: Schema.optionalKey(
    Schema.Union([Schema.String, Schema.Array(Schema.String)])
  ),
});
const Marketplaces = Schema.Record(
  Schema.String,
  Schema.Struct({
    source: Schema.Struct({
      repo: Schema.optionalKey(Schema.String),
      url: Schema.optionalKey(Schema.String),
    }),
  })
);

/** A skill that comes and goes with its plugin. */
export interface BundledSkill {
  readonly folder: string;
  readonly name: string;
  readonly plugin: string;
  readonly repo: string;
}

/** Name of an item for a skill that belongs to a plugin, as agents call it. */
export const bundledName = ({ name, plugin }: BundledSkill) =>
  `${plugin}:${name}`;

/** The plugins of Claude Code, and the skills they bring. */
export class Plugins extends Context.Service<
  Plugins,
  {
    /** Plugin -> its folder. */
    readonly folders: Effect.Effect<
      Readonly<Record<string, string>>,
      Unreadable
    >;
    /** Where the marketplace of a plugin like `name@market` comes from. */
    readonly marketSource: (
      plugin: string
    ) => Effect.Effect<string, Unreadable>;
    readonly skills: Effect.Effect<readonly BundledSkill[], Unreadable>;
  }
>()("hangar/cli/Plugins") {
  static readonly layer = Layer.effect(
    Plugins,
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const lists = yield* Lists;
      const machine = yield* Machine;
      const readData = yield* makeReadData;
      const { isSkill, skillsIn } = yield* makeFindSkills;

      const folders = readData(
        "~/.claude/plugins/installed_plugins.json",
        Installed,
        { plugins: {} }
      ).pipe(
        Effect.map((found): Readonly<Record<string, string>> =>
          Object.fromEntries(
            Object.entries(found.plugins).map(([name, installs]) => [
              name,
              installs[0]?.installPath ?? "",
            ])
          )
        )
      );

      const marketSource = Effect.fnUntraced(function* (plugin: string) {
        const market = plugin.split("@").at(-1) ?? "";
        const known = yield* readData(
          "~/.claude/plugins/known_marketplaces.json",
          Marketplaces,
          {}
        );
        const source = known[market]?.source;
        return source?.repo ?? source?.url ?? market;
      });

      /** A plugin names its skills one by one, or the folder they are in. */
      const skillsOf = Effect.fnUntraced(
        function* (folder: string, repo: string) {
          const plugin = yield* readData(
            path.join(folder, ".claude-plugin/plugin.json"),
            PluginJson,
            { name: path.basename(folder) }
          );
          const places = [plugin.skills ?? "skills"]
            .flat()
            .map((place) => path.join(folder, place));
          const found = yield* Effect.forEach(
            places,
            Effect.fnUntraced(function* (place) {
              if (yield* isSkill(place)) {
                return [place];
              }
              const names = yield* skillsIn(place);
              return names.map((name) => path.join(place, name));
            }),
            { concurrency: "unbounded" }
          );
          return found.flat().map((place): BundledSkill => ({
            folder: place,
            name: path.basename(place),
            plugin: plugin.name,
            repo,
          }));
        },
        // One broken plugin should not hide every other skill.
        Effect.orElseSucceed((): readonly BundledSkill[] => [])
      );

      const skills = Effect.gen(function* () {
        const ofClaude = yield* Effect.forEach(
          Object.entries(yield* folders),
          ([name, folder]) =>
            marketSource(name).pipe(
              Effect.flatMap((repo) => skillsOf(folder, repo))
            )
        );
        // Another program loads these, so Claude doesn't list them.
        const { "plugin-folders": others } = yield* lists.agents;
        const ofOthers = yield* Effect.forEach(
          Object.entries(others),
          ([folder, repo]) => skillsOf(machine.at(folder), repo)
        );
        return [...ofClaude, ...ofOthers].flat();
      });

      return Plugins.of({ folders, marketSource, skills });
    })
  );
}
