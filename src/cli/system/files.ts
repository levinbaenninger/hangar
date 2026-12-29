import { Effect, FileSystem, Schema } from "effect";
import { parse } from "smol-toml";

import { Machine } from "./machine.ts";
import { Unreadable } from "./shell.ts";

/** Makes the function that reads JSON and TOML files of other programs. */
export const makeReadData = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const machine = yield* Machine;

  /** Answers with `empty` for a file that isn't there yet, such as on a new machine. */
  return Effect.fnUntraced(function* <S extends Schema.Constraint>(
    name: string,
    schema: S,
    empty: S["Type"]
  ) {
    const full = machine.at(name);
    const isThere = yield* fs
      .exists(full)
      .pipe(Effect.orElseSucceed(() => false));
    if (!isThere) {
      return empty;
    }
    const failed = (error: { readonly message: string }) =>
      new Unreadable({ message: `${name}: ${error.message}` });
    const text = yield* fs.readFileString(full).pipe(Effect.mapError(failed));
    const data = yield* Effect.try({
      catch: (cause) => failed({ message: String(cause) }),
      try: (): unknown =>
        name.endsWith(".toml") ? parse(text) : JSON.parse(text),
    });
    return yield* Schema.decodeUnknownEffect(schema)(data).pipe(
      Effect.mapError(failed)
    );
  });
});
