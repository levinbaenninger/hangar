import { Clock, Context, Effect, FileSystem, Layer, Schema } from "effect";

import { isThere } from "./system/files.ts";
import { Machine } from "./system/machine.ts";
import { Shell } from "./system/shell.ts";

const Health = Schema.Struct({
  watcher: Schema.optionalKey(
    Schema.Struct({ consecutive_failures: Schema.optionalKey(Schema.Finite) })
  ),
});
const SyncState = Schema.Struct({
  conflicts: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  /** Set from the first failed push or fetch until one works again. */
  failing_since: Schema.optionalKey(Schema.String),
});

const hour = 3600;
/** Long enough to not report every moment without internet. */
const patience = 600;

/** Whether mise is saving and pushing edits to tracked files. */
export class Sync extends Context.Service<
  Sync,
  {
    /** Reasons why it is not. Empty when all is well. */
    readonly problems: Effect.Effect<readonly string[]>;
  }
>()("hangar/cli/Sync") {
  static readonly layer = Layer.effect(
    Sync,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const machine = yield* Machine;
      const shell = yield* Shell;
      const state = (name: string) =>
        machine.at(`~/.local/state/mise/history/${name}`);

      const json = <S extends Schema.Constraint>(
        name: string,
        schema: S,
        empty: S["Type"]
      ) =>
        fs.readFileString(state(name)).pipe(
          Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(schema))),
          Effect.orElseSucceed(() => empty)
        );

      const watching = shell.read("pgrep", "-f", "mise dot watch").pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false)
      );

      /** When the unpushed saves were made, in seconds. */
      const unpushed = shell
        .read(
          "git",
          "-C",
          state("repo.git"),
          "log",
          "--format=%ct",
          "refs/remotes/origin/setup..refs/heads/main"
        )
        .pipe(
          Effect.map((output) =>
            output.split("\n").filter(Boolean).map(Number)
          ),
          Effect.option
        );

      const problems = Effect.gen(function* () {
        // mise can also be used without its history, and then nothing syncs.
        if (!(yield* isThere(fs, state("")))) {
          return [];
        }
        const now = (yield* Clock.currentTimeMillis) / 1000;
        const [isWatching, health, sync, waiting] = yield* Effect.all(
          [
            watching,
            json("health.json", Health, {}),
            json("sync.json", SyncState, {}),
            unpushed,
          ],
          { concurrency: "unbounded" }
        );
        const found: string[] = [];
        if (!isWatching) {
          found.push(
            "edits are not being saved; run `mise bootstrap services apply`"
          );
        }
        if ((health.watcher?.consecutive_failures ?? 0) > 0) {
          found.push("saving edits fails; run `mise dot status`");
        }
        if ((sync.conflicts ?? []).length > 0) {
          found.push(
            "a file changed on two machines, so syncing is paused; run `mise dot status`"
          );
        }
        const failingSince = Date.parse(sync.failing_since ?? "") / 1000;
        if (now - failingSince > patience) {
          found.push(
            "edits are saved, but pushing them fails; run `mise dot status`"
          );
        }
        if (waiting._tag === "None") {
          found.push("the sync state can't be read; run `mise dot status`");
        } else if (waiting.value.some((at) => now - at > hour)) {
          found.push(
            "edits have not been pushed for over an hour; run `mise dot sync`"
          );
        }
        return found;
      });

      return Sync.of({ problems });
    })
  );
}
