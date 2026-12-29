import { Context, Effect, FileSystem, Layer, Path, Schema } from "effect";

import { makeReadData } from "../system/data.ts";
import { isThere, namesIn } from "../system/files.ts";
import { Machine } from "../system/machine.ts";
import type { Unreadable } from "../system/unreadable.ts";

const SkillLock = Schema.Struct({
  skills: Schema.Record(
    Schema.String,
    Schema.Struct({ source: Schema.optionalKey(Schema.String) })
  ),
});
/** The `description` of a SKILL.md, which is YAML but only ever one line here. */
export const skillDescription = (markdown: string) => {
  const line =
    /^description:\s*(?<text>.+)$/mu.exec(markdown)?.groups?.text?.trim() ?? "";
  if (/^[>|]/u.test(line)) {
    return "";
  }
  return line.replace(/^(?<quote>["'])(?<inner>.*)\k<quote>$/u, "$<inner>");
};

/** Whether a folder holds a skill, and which of the folders in it do. */
export const makeFindSkills = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const isSkill = (folder: string) =>
    isThere(fs, path.join(folder, "SKILL.md"));
  const skillsIn = (folder: string) =>
    namesIn(fs, folder).pipe(
      Effect.flatMap(
        Effect.filter((name) => isSkill(path.join(folder, name)), {
          concurrency: "unbounded",
        })
      )
    );
  return { isSkill, skillsIn };
});

/** The skills on this machine, and where they are. */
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

      const { skillsIn } = yield* makeFindSkills;

      const roots = [
        machine.at("~/.agents/skills"),
        machine.at("~/.claude/skills"),
      ] as const;

      const own = Effect.gen(function* () {
        const dotfiles = yield* fs.realPath(machine.at("~/.config/mise"));
        const names = yield* skillsIn(roots[0]);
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
        claude: skillsIn(roots[1]),
        describe,
        folders: (name) => roots.map((root) => path.join(root, name)),
        own,
        shared: skillsIn(roots[0]),
        sources,
      });
    })
  );
}
