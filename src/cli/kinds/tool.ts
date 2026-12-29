import { Effect, FileSystem, Path } from "effect";

import { ListLine, shortName } from "../../shared/domain.ts";
import { Homebrew } from "../homebrew/homebrew.ts";
import { headingsOf } from "../lists/brewfile.ts";
import { Lists } from "../lists/lists.ts";
import { withoutNotes } from "./kind.ts";
import type { KindRules } from "./kind.ts";

/** Command line tools from Homebrew, which calls them formulae. */
export const makeTool = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const homebrew = yield* Homebrew;
  const lists = yield* Lists;

  return {
    describe: homebrew.known.pipe(
      Effect.map(({ formulae }) => {
        const known = new Map(formulae.map((one) => [one.full_name, one]));
        return (item) =>
          Effect.succeed({
            ...item,
            about: known.get(item.name)?.desc ?? "",
            homepage: known.get(item.name)?.homepage ?? null,
          });
      })
    ),
    find: Effect.gen(function* () {
      const [wanted, leaves, prefix] = yield* Effect.all(
        [homebrew.wanted("tool"), homebrew.leaves, homebrew.prefix],
        { concurrency: "unbounded" }
      );
      // A listed tool counts as installed even when another one pulled it in.
      // opt/ also has the aliases, such as python for python@3.15.
      const present = new Map<string, string>();
      for (const name of wanted) {
        const real = yield* fs
          .realPath(path.join(prefix, "opt", shortName(name)))
          .pipe(Effect.option);
        if (real._tag === "Some") {
          present.set(name, path.basename(path.dirname(real.value)));
        }
      }
      const covered = new Set(present.values());
      const extra = leaves.filter((name) => !covered.has(shortName(name)));
      return {
        installed: withoutNotes([...extra, ...present.keys()]),
        wanted: withoutNotes(wanted),
      };
    }),
    keepLine: (name) =>
      Effect.succeed(
        new ListLine({ file: "Brewfile", line: `brew "${name}"` })
      ),
    relate: () =>
      lists.brewfileEntries.pipe(
        Effect.map((entries) => ({ origins: headingsOf(entries, "tool") }))
      ),
    uninstall: (names) =>
      Effect.succeed(
        names.map((name) => ["brew", "uninstall", "--formula", name])
      ),
  } satisfies KindRules;
});
