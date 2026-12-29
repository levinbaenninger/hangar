import { Context, Effect, FileSystem, Layer, Path, Schema } from "effect";

import { makeReadData } from "../system/files.ts";
import { Machine } from "../system/machine.ts";
import type { Unreadable } from "../system/shell.ts";

const SkillLock = Schema.Struct({
  skills: Schema.Record(
    Schema.String,
    Schema.Struct({ source: Schema.optionalKey(Schema.String) })
  ),
});
const Plugins = Schema.Struct({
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

/** T3 Code loads this plugin itself, so Claude doesn't list it. */
const pstack = {
  folder: "~/.local/share/t3-pstack/plugin",
  repo: "chhoumann/t3-pstack",
};

/** A skill that comes and goes with its plugin. */
export interface BundledSkill {
  readonly folder: string;
  readonly name: string;
  readonly plugin: string;
  readonly repo: string;
}

/** The `description` of a SKILL.md, which is YAML but only ever one line here. */
export const skillDescription = (markdown: string) => {
  const line =
    /^description:\s*(?<text>.+)$/mu.exec(markdown)?.groups?.text?.trim() ?? "";
  if (/^[>|]/u.test(line)) {
    return "";
  }
  return line.replace(/^(?<quote>["'])(?<inner>.*)\k<quote>$/u, "$<inner>");
};

/** Name of an item for a skill that belongs to a plugin, as agents call it. */
export const bundledName = ({ name, plugin }: BundledSkill) =>
  `${plugin}:${name}`;

/** The skills and Claude plugins on this machine, and where they are. */
export class Skills extends Context.Service<
  Skills,
  {
    readonly shared: Effect.Effect<readonly string[]>;
    readonly claude: Effect.Effect<readonly string[]>;
    /** Skills that are part of the dotfiles, and linked from there. */
    readonly own: Effect.Effect<ReadonlySet<string>>;
    /** The repo of each skill that the skills command installed. */
    readonly sources: Effect.Effect<
      Readonly<Record<string, string>>,
      Unreadable
    >;
    readonly bundled: Effect.Effect<readonly BundledSkill[], Unreadable>;
    /** Plugin -> its folder. */
    readonly plugins: Effect.Effect<
      Readonly<Record<string, string>>,
      Unreadable
    >;
    /** Where the marketplace of a plugin like `name@market` comes from. */
    readonly marketSource: (
      plugin: string
    ) => Effect.Effect<string, Unreadable>;
    /** The folders a skill can be in, the first one that exists counts. */
    readonly folders: (name: string) => readonly string[];
    readonly describe: (folders: readonly string[]) => Effect.Effect<string>;
  }
>()("dot/cli/Skills") {
  static readonly layer = Layer.effect(
    Skills,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const machine = yield* Machine;
      const readData = yield* makeReadData;

      const isSkill = (folder: string) =>
        fs
          .exists(path.join(folder, "SKILL.md"))
          .pipe(Effect.orElseSucceed(() => false));

      const namesIn = Effect.fnUntraced(function* (folder: string) {
        const names = yield* fs
          .readDirectory(folder)
          .pipe(Effect.orElseSucceed(() => []));
        return yield* Effect.filter(
          names,
          (name) => isSkill(path.join(folder, name)),
          { concurrency: "unbounded" }
        );
      });

      const roots = [
        machine.at("~/.agents/skills"),
        machine.at("~/.claude/skills"),
      ] as const;

      const own = Effect.gen(function* () {
        const dotfiles = yield* fs.realPath(machine.at("~/.config/mise"));
        const names = yield* namesIn(roots[0]);
        const found = yield* Effect.filter(names, (name) =>
          fs.realPath(path.join(roots[0], name)).pipe(
            Effect.map((place) => place.startsWith(`${dotfiles}/`)),
            Effect.orElseSucceed(() => false)
          )
        );
        return new Set(found);
      }).pipe(Effect.orElseSucceed(() => new Set<string>()));

      const sources = readData("~/.agents/.skill-lock.json", SkillLock, {
        skills: {},
      }).pipe(
        Effect.map(({ skills }): Readonly<Record<string, string>> =>
          Object.fromEntries(
            Object.entries(skills).map(([name, entry]) => [
              name,
              entry.source ?? "",
            ])
          )
        )
      );

      const plugins = readData(
        "~/.claude/plugins/installed_plugins.json",
        Plugins,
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
              const names = yield* namesIn(place);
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

      const bundled = Effect.gen(function* () {
        const ofClaude = yield* Effect.forEach(
          Object.entries(yield* plugins),
          ([name, folder]) =>
            marketSource(name).pipe(
              Effect.flatMap((repo) => skillsOf(folder, repo))
            )
        );
        const ofPstack = yield* skillsOf(
          machine.at(pstack.folder),
          pstack.repo
        );
        return [...ofClaude.flat(), ...ofPstack];
      });

      const describe = (folders: readonly string[]) =>
        Effect.firstSuccessOf(
          folders.map((folder) =>
            fs.readFileString(path.join(folder, "SKILL.md"))
          )
        ).pipe(
          Effect.map(skillDescription),
          Effect.orElseSucceed(() => "")
        );

      return Skills.of({
        bundled,
        claude: namesIn(roots[1]),
        describe,
        folders: (name) => roots.map((root) => path.join(root, name)),
        marketSource,
        own,
        plugins,
        shared: namesIn(roots[0]),
        sources,
      });
    })
  );
}
