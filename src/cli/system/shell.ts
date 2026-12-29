import { stripVTControlCharacters } from "node:util";

import type { Option } from "effect";
import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Path,
  Schema,
  Stream,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { isThere } from "./files.ts";
import { Machine } from "./machine.ts";
import { Unreadable, unreadable } from "./unreadable.ts";

export type Command = readonly [program: string, ...args: string[]];

export const describe = (command: Command) => command.join(" ");

/** The data in the JSON that a command printed. */
export const parseOutput =
  <S extends Schema.Constraint>(source: string, schema: S) =>
  (output: string) =>
    Schema.decodeEffect(Schema.fromJsonString(schema))(output).pipe(
      Effect.mapError(unreadable(source))
    );

const text = (bytes: Stream.Stream<Uint8Array, unknown>) =>
  bytes.pipe(
    Stream.decodeText(),
    Stream.mkString,
    Effect.orElseSucceed(() => "")
  );

/** Runs other programs. */
export class Shell extends Context.Service<
  Shell,
  {
    /** The output of a command that has to succeed. */
    readonly read: (...command: Command) => Effect.Effect<string, Unreadable>;
    /** Runs in the terminal, where it can ask for a password. True when it succeeded. */
    readonly attached: (...command: Command) => Effect.Effect<boolean>;
    /** The output line by line, then whether it succeeded. */
    readonly lines: (...command: Command) => Stream.Stream<string | boolean>;
    readonly which: (program: string) => Effect.Effect<Option.Option<string>>;
  }
>()("hangar/cli/Shell") {
  static readonly layer = Layer.effect(
    Shell,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const machine = yield* Machine;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

      const options = {
        env: {
          // T3 Code sets this for its sessions, and t3-pstack's installer objects.
          CLAUDE_CODE_PLUGIN_DIRS: undefined,
          DO_NOT_TRACK: "1",
          HOMEBREW_NO_AUTO_UPDATE: "1",
          HOMEBREW_NO_ENV_HINTS: "1",
          PATH: machine.bins.join(":"),
          ...(machine.interop === "" ? {} : { WSL_INTEROP: machine.interop }),
        },
        extendEnv: true,
      } as const;

      const real = (program: string) => machine.standIns[program] ?? program;

      const read = Effect.fn("Shell.read")(
        function* (...command: Command) {
          const [program, ...args] = command;
          const handle = yield* spawner.spawn(
            ChildProcess.make(real(program), args, {
              ...options,
              stdin: "ignore",
            })
          );
          const [stdout, stderr, code] = yield* Effect.all(
            [text(handle.stdout), text(handle.stderr), handle.exitCode],
            { concurrency: "unbounded" }
          );
          if (code !== 0) {
            const why = (stderr || stdout).trim().slice(-200);
            return yield* new Unreadable({
              message: `${describe(command)}: ${why}`,
            });
          }
          return stdout;
        },
        (effect, ...command) =>
          effect.pipe(
            Effect.scoped,
            Effect.timeout("60 seconds"),
            Effect.catchTag(["PlatformError", "TimeoutError"], (error) =>
              Effect.fail(unreadable(command[0])(error))
            )
          )
      );

      const attached = Effect.fn("Shell.attached")(
        (...[program, ...args]: Command) =>
          spawner
            .exitCode(
              ChildProcess.make(real(program), args, {
                ...options,
                stderr: "inherit",
                stdin: "inherit",
                stdout: "inherit",
              })
            )
            .pipe(
              Effect.map((code) => code === 0),
              Effect.orElseSucceed(() => false)
            )
      );

      const lines = (...[program, ...args]: Command) =>
        Stream.unwrap(
          spawner
            .spawn(
              ChildProcess.make(real(program), args, {
                ...options,
                stdin: "ignore",
              })
            )
            .pipe(
              Effect.map((handle) =>
                handle.all.pipe(
                  Stream.decodeText(),
                  Stream.splitLines,
                  Stream.map(stripVTControlCharacters),
                  Stream.concat(
                    Stream.fromEffect(
                      handle.exitCode.pipe(Effect.map((code) => code === 0))
                    )
                  )
                )
              )
            )
        ).pipe(Stream.catch((error) => Stream.make(error.message, false)));

      const which = Effect.fn("Shell.which")((program: string) =>
        Effect.findFirst(
          machine.bins.map((bin) => path.join(bin, program)),
          (file) => isThere(fs, file)
        )
      );

      return Shell.of({ attached, lines, read, which });
    })
  );
}
