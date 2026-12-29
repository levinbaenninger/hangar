import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, Layer } from "effect";
import { Command } from "effect/cli";

import { dot } from "./commands/dot.ts";
import { services } from "./services.ts";
import { Machine } from "./system/machine.ts";
import { Shell } from "./system/shell.ts";

const fail = (error: { readonly message: string }) =>
  Console.error(`dot: ${error.message}`).pipe(
    Effect.andThen(
      Effect.sync(() => {
        process.exitCode = 1;
      })
    )
  );

Command.run(dot, { version: "2.0.0" }).pipe(
  Effect.catchTag(["DotError", "NotAllowed", "Unreadable"], fail),
  Effect.provide(
    services.pipe(
      Layer.provideMerge(Shell.layer),
      Layer.provideMerge(Machine.layer),
      Layer.provideMerge(NodeServices.layer)
    )
  ),
  (program) => {
    NodeRuntime.runMain(program);
  }
);
