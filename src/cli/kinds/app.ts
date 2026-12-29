import { Effect, FileSystem, Path } from "effect";

import { ListLine } from "../../shared/domain.ts";
import { appsOf } from "../homebrew/catalog.ts";
import { Homebrew } from "../homebrew/homebrew.ts";
import { headingsOf } from "../lists/brewfile.ts";
import { Lists } from "../lists/lists.ts";
import { Apps } from "../mac/apps.ts";
import { Machine } from "../system/machine.ts";
import { withoutNotes } from "./kind.ts";
import type { KindRules } from "./kind.ts";

/** Mac apps from Homebrew, which calls them casks. */
export const makeApp = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const apps = yield* Apps;
  const homebrew = yield* Homebrew;
  const lists = yield* Lists;
  const machine = yield* Machine;

  return {
    describe: Effect.gen(function* () {
      const [{ casks }, installed, here] = yield* Effect.all(
        [
          homebrew.known,
          homebrew.installed.pipe(Effect.orElseSucceed(() => ({ casks: [] }))),
          apps.installed,
        ],
        { concurrency: "unbounded" }
      );
      const known = new Map(casks.map((cask) => [cask.token, cask]));
      /** Apps that were deleted by hand, so only Homebrew still lists them. */
      const gone = new Set(
        installed.casks
          .filter(({ artifacts }) => {
            const names = appsOf(artifacts);
            return names.length > 0 && !names.some((name) => here.has(name));
          })
          .map(({ token }) => token)
      );
      return (item) => {
        const cask = known.get(item.name);
        const isGone = gone.has(item.name);
        return Effect.succeed({
          ...item,
          about: isGone ? "Deleted, but still in Homebrew" : (cask?.desc ?? ""),
          homepage: cask?.homepage ?? null,
          keep:
            isGone && item.state === "unlisted"
              ? "The app is gone. Uninstall makes Homebrew forget it."
              : item.keep,
          title: cask?.name[0] ?? item.name,
        });
      };
    }),
    find: Effect.gen(function* () {
      if (!machine.isMac) {
        return { installed: {}, wanted: {} };
      }
      const wanted = yield* homebrew.wanted("app");
      const entries = yield* fs
        .readDirectoryEntries(path.join(yield* homebrew.prefix, "Caskroom"))
        .pipe(Effect.orElseSucceed(() => []));
      // A renamed cask leaves a link with its old name behind; skip those.
      const installed = entries
        .filter((entry) => entry.type === "Directory")
        .map((entry) => entry.name);
      return {
        installed: withoutNotes(installed),
        wanted: withoutNotes(wanted),
      };
    }),
    keepLine: (name) =>
      homebrew.installed.pipe(
        // A new machine finds a cask from a tap only by its full name.
        Effect.map(
          ({ casks }) =>
            casks.find(({ token }) => token === name)?.full_token ?? name
        ),
        Effect.orElseSucceed(() => name),
        Effect.map(
          (full) =>
            new ListLine({
              file: "Brewfile",
              line: `cask "${full}" if OS.mac?`,
            })
        )
      ),
    relate: () =>
      lists.brewfileEntries.pipe(
        Effect.map((entries) => ({ origins: headingsOf(entries, "app") }))
      ),
    uninstall: (names) =>
      Effect.succeed(
        names.map((name) => ["brew", "uninstall", "--cask", name])
      ),
  } satisfies KindRules;
});
