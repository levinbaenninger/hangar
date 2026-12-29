import { spawn } from "node:child_process";

import { Console, Effect, FileSystem, Option, Schedule, Schema } from "effect";

import { HangarError } from "../../shared/rpc.ts";
import { changedAt } from "../system/files.ts";
import { Machine } from "../system/machine.ts";
import { Shell } from "../system/shell.ts";

/** Where the running page is, for the next `hangar open`. */
export const Running = Schema.Struct({
  /** When the program was built. An older one has to make room. */
  build: Schema.Finite,
  pid: Schema.Int,
  url: Schema.String,
});
const RunningJson = Schema.fromJsonString(Running);
export const runningFile = "~/.cache/hangar/page.json";

const program = import.meta.filename;
export const buildTime = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  return changedAt(yield* fs.stat(program)) ?? 0;
}).pipe(Effect.orElseSucceed(() => 0));

/** The page that runs already, if it answers. */
const findRunning = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const machine = yield* Machine;
  const running = yield* fs
    .readFileString(machine.at(runningFile))
    .pipe(Effect.flatMap(Schema.decodeEffect(RunningJson)));
  const page = yield* Effect.tryPromise(async () => {
    const response = await fetch(running.url);
    return await response.text();
  });
  // Something else may have taken the port since.
  return page.includes('name="hangar-token"')
    ? Option.some(running)
    : Option.none();
}).pipe(Effect.orElseSucceed(() => Option.none<typeof Running.Type>()));

/** Opens the page, and starts its server in the background when needed. */
export const open = Effect.fn("open")(function* (options: {
  readonly browser: boolean;
}) {
  const machine = yield* Machine;
  const shell = yield* Shell;
  const build = yield* buildTime;
  const isCurrent = (found: Option.Option<typeof Running.Type>) =>
    Option.exists(found, (page) => page.build === build);
  const before = yield* findRunning;
  if (!isCurrent(before)) {
    if (Option.isSome(before)) {
      const { pid } = before.value;
      yield* Effect.try(() => process.kill(pid)).pipe(Effect.ignore);
      yield* Effect.sleep("300 millis");
    }
    yield* Effect.sync(() => {
      spawn(process.execPath, [program, "serve"], {
        detached: true,
        stdio: "ignore",
      }).unref();
    });
  }
  const running = yield* findRunning.pipe(
    Effect.repeat({
      schedule: Schedule.spaced("50 millis"),
      times: 100,
      until: isCurrent,
    })
  );
  if (Option.isNone(running) || !isCurrent(running)) {
    return yield* new HangarError({
      message: "the page did not start. Run `hangar serve` to see why.",
    });
  }
  const { url } = running.value;
  yield* Console.log(url);
  if (options.browser) {
    yield* shell.attached(machine.isMac ? "open" : "xdg-open", url);
  }
});
