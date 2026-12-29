import { Console, Effect, Option, Ref } from "effect";
import { Command, Flag } from "effect/cli";

import { Kind, shortName } from "../../shared/domain.ts";
import { DotError } from "../../shared/rpc.ts";
import { Changes } from "../changes.ts";
import { Inventory } from "../inventory.ts";
import { Setup } from "../setup.ts";
import { Shell, describe } from "../system/shell.ts";
import type { Run } from "../system/tasks.ts";
import { nameArgument, paint } from "./common.ts";

/** Runs the steps in this terminal, and fails in the end when one of them did. */
const attached = Effect.fnUntraced(function* <E>(
  steps: (run: Run) => Effect.Effect<void, E>
) {
  const shell = yield* Shell;
  const failed = yield* Ref.make<readonly string[]>([]);
  yield* steps(
    Effect.fnUntraced(function* (...command) {
      yield* Console.log(paint("dim", `$ ${describe(command)}`));
      const worked = yield* shell.attached(...command);
      if (!worked) {
        yield* Ref.update(failed, (all) => [
          ...all,
          describe(command).slice(0, 120),
        ]);
      }
      return worked;
    })
  );
  const failures = yield* Ref.get(failed);
  if (failures.length > 0) {
    return yield* new DotError({
      message: `these steps failed:\n${failures.map((step) => `  ${step}`).join("\n")}`,
    });
  }
  yield* Console.log("\nDone.");
});

export const apply = Command.make("apply", {}, () =>
  Setup.use((setup) => attached(setup.apply))
).pipe(
  Command.withDescription("Install what is missing, sync the agent settings")
);

export const update = Command.make("update", {}, () =>
  Setup.use((setup) => attached(setup.update))
).pipe(Command.withDescription("Update skills, plugins and npm tools"));

export const move = Command.make("move", { name: nameArgument }, ({ name }) =>
  Changes.use((changes) => attached((run) => changes.move([name], run)))
).pipe(
  Command.withDescription(
    "Let Homebrew take over an app that was downloaded by hand"
  )
);

export const remove = Command.make(
  "remove",
  {
    kind: Flag.Literals("kind", Kind.literals).pipe(
      Flag.withDescription("Only this kind, when several share the name"),
      Flag.optional
    ),
    name: nameArgument,
  },
  Effect.fn("remove")(function* ({ kind, name }) {
    const changes = yield* Changes;
    const inventory = yield* Inventory;
    const removable = (yield* inventory.sections)
      .flatMap(({ items }) => items)
      .filter((item) => item.name === name || shortName(item.name) === name)
      .filter((item) => Option.getOrElse(kind, () => item.kind) === item.kind)
      .filter((item) => item.remove !== null);
    if (removable.length !== 1) {
      const kinds = removable.map((item) => item.kind).join(" or ");
      return yield* new DotError({
        message:
          removable.length === 0
            ? `nothing called '${name}' can be removed.`
            : `'${name}' is in several lists. Say which with --kind ${kinds}.`,
      });
    }
    yield* attached((run) => changes.remove(removable, run));
  })
).pipe(Command.withDescription("Uninstall something and take it off its list"));
