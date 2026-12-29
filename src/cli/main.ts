import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, Layer } from "effect";
import { Command } from "effect/cli";

import { hangar } from "./commands/hangar.ts";
import { services } from "./services.ts";
import { Machine } from "./system/machine.ts";
import { Shell } from "./system/shell.ts";

const fail = (error: { readonly message: string }) =>
  Console.error(`hangar: ${error.message}`).pipe(
    Effect.andThen(
      Effect.sync(() => {
        process.exitCode = 1;
      })
    )
  );

Command.run(hangar, { version: "2.0.0" }).pipe(
  Effect.catchTag(["HangarError", "NotAllowed", "Unreadable"], fail),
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
