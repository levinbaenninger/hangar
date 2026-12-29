import { Effect, FileSystem, Schema } from "effect";
import { parse } from "smol-toml";

import { isThere } from "./files.ts";
import { Machine } from "./machine.ts";
import { unreadable } from "./unreadable.ts";

/** The data in a JSON or TOML file. Its name tells which one it is. */
export const parseFile = <S extends Schema.Constraint>(
  name: string,
  text: string,
  schema: S
) =>
  Effect.try({
    catch: (cause) => unreadable(name)({ message: String(cause) }),
    try: (): unknown =>
      name.endsWith(".toml") ? parse(text) : JSON.parse(text),
  }).pipe(
    Effect.flatMap((data) =>
      Schema.decodeUnknownEffect(schema)(data).pipe(
        Effect.mapError(unreadable(name))
      )
    )
  );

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
    if (!(yield* isThere(fs, full))) {
      return empty;
    }
    const text = yield* fs
      .readFileString(full)
      .pipe(Effect.mapError(unreadable(name)));
    return yield* parseFile(name, text, schema);
  });
});
