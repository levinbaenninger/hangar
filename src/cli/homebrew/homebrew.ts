import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Schema,
} from "effect";

import type { BrewfileKind } from "../lists/brewfile.ts";
import { Lists } from "../lists/lists.ts";
import { isThere } from "../system/files.ts";
import { Shell, parseOutput } from "../system/shell.ts";
import { Unreadable } from "../system/unreadable.ts";
import { Artifacts } from "./catalog.ts";

const BrewInfo = Schema.Struct({
  casks: Schema.Array(
    Schema.Struct({
      artifacts: Artifacts,
      desc: Schema.NullOr(Schema.String),
      full_token: Schema.String,
      homepage: Schema.NullOr(Schema.String),
      name: Schema.Array(Schema.String),
      token: Schema.String,
    })
  ),
  formulae: Schema.Array(
    Schema.Struct({
      desc: Schema.NullOr(Schema.String),
      full_name: Schema.String,
      homepage: Schema.NullOr(Schema.String),
    })
  ),
});
type BrewInfo = typeof BrewInfo.Type;
const nothing: BrewInfo = { casks: [], formulae: [] };

const flags = { app: "--cask", tool: "--formula" } as const;
const words = (output: string) => output.split(/\s+/u).filter(Boolean);

/** What Homebrew says. It takes its time, so some answers are kept for a while. */
export class Homebrew extends Context.Service<
  Homebrew,
  {
    /** What it knows about all that it installed. */
    readonly installed: Effect.Effect<BrewInfo, Unreadable>;
    /** The same, together with what only other machines have. */
    readonly known: Effect.Effect<BrewInfo>;
    /** Asks again next time what is installed, after something changed. */
    readonly forget: Effect.Effect<void>;
    /** Tools somebody asked for, so not those another one needs. */
    readonly leaves: Effect.Effect<readonly string[], Unreadable>;
    /** Where it installs things, such as /opt/homebrew. */
    readonly prefix: Effect.Effect<string, Unreadable>;
    /** What the Brewfile lists for this machine. */
    readonly wanted: (
      kind: BrewfileKind
    ) => Effect.Effect<readonly string[], Unreadable>;
  }
>()("hangar/cli/Homebrew") {
  static readonly layer = Layer.effect(
    Homebrew,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const lists = yield* Lists;
      const path = yield* Path.Path;
      const shell = yield* Shell;

      const info = (...args: readonly string[]) =>
        shell
          .read("brew", "info", "--json=v2", ...args)
          .pipe(Effect.flatMap(parseOutput("brew info", BrewInfo)));

      // The page asks for the overview and the icons at the same time.
      const [installed, forget] = yield* info("--installed").pipe(
        Effect.cachedInvalidateWithTTL("30 seconds")
      );

      /**
       * What Homebrew knows about these. It answers nothing at all when it does
       * not know one of them, so that one is left out and the rest asked again.
       */
      const ask = (
        kind: BrewfileKind,
        names: readonly string[]
      ): Effect.Effect<BrewInfo> =>
        names.length === 0
          ? Effect.succeed(nothing)
          : info(flags[kind], ...names).pipe(
              Effect.catch(({ message }) => {
                const rest = names.filter(
                  (name) =>
                    !new RegExp(`["']${RegExp.escape(name)}["']`, "u").test(
                      message
                    )
                );
                return ask(kind, rest.length < names.length ? rest : []);
              })
            );

      /** What only other machines have, as far as Homebrew here knows it. */
      const elsewhere = yield* lists.limits.pipe(
        Effect.flatMap((limits) => {
          const askFor = (kind: BrewfileKind) =>
            ask(
              kind,
              [...limits.values()]
                .filter((limit) => limit.kind === kind)
                .map(({ name }) => name)
                // A tap that is not here is unknown too.
                .filter((name) => !name.includes("/"))
            );
          return Effect.all([askFor("app"), askFor("tool")], {
            concurrency: "unbounded",
          });
        }),
        Effect.map(([apps, tools]) => ({
          casks: apps.casks,
          formulae: tools.formulae,
        })),
        // They only miss their descriptions then.
        Effect.orElseSucceed(() => nothing),
        Effect.cachedWithTTL("1 hour")
      );

      const known = Effect.all(
        [elsewhere, installed.pipe(Effect.orElseSucceed(() => nothing))],
        { concurrency: "unbounded" }
      ).pipe(
        Effect.map(([there, here]) => ({
          casks: [...there.casks, ...here.casks],
          formulae: [...there.formulae, ...here.formulae],
        }))
      );

      return Homebrew.of({
        forget,
        installed,
        known,
        leaves: shell
          .read("brew", "leaves", "--installed-on-request")
          .pipe(Effect.map(words)),
        prefix: shell.which("brew").pipe(
          Effect.flatMap(
            Option.match({
              onNone: () =>
                Effect.fail(
                  new Unreadable({ message: "Homebrew is not installed" })
                ),
              onSome: (brew) =>
                Effect.succeed(path.dirname(path.dirname(brew))),
            })
          )
        ),
        wanted: Effect.fnUntraced(function* (kind) {
          if (!(yield* isThere(fs, lists.brewfile))) {
            return [];
          }
          return words(
            yield* shell.read(
              "brew",
              "bundle",
              "list",
              flags[kind],
              `--file=${lists.brewfile}`
            )
          );
        }),
      });
    })
  );
}
