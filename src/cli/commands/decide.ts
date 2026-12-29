import { Console, Effect, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { Profile, shortName } from "../../shared/domain.ts";
import { HangarError } from "../../shared/rpc.ts";
import { Inventory } from "../inventory.ts";
import { Lists } from "../lists/lists.ts";
import { itemsCalled, nameArgument } from "./common.ts";

const undecided = Effect.fnUntraced(function* (name: string) {
  const found = (yield* itemsCalled(name)).filter(
    ({ state }) => state === "unlisted"
  );
  if (found.length === 0) {
    return yield* new HangarError({
      message: `nothing called '${name}' is installed and off the list. Run \`hangar\` to see what is.`,
    });
  }
  return found;
});

export const add = Command.make(
  "add",
  { name: nameArgument },
  Effect.fn("add")(function* ({ name }) {
    const inventory = yield* Inventory;
    for (const item of yield* undecided(name)) {
      yield* inventory.keep(item).pipe(
        Effect.flatMap((line) =>
          Console.log(`${item.name}: added to ${line.file}`)
        ),
        Effect.catchTag("HangarError", (error) => Console.log(error.message))
      );
    }
  })
).pipe(Command.withDescription("Put something you installed on its list"));

export const ignore = Command.make(
  "ignore",
  { name: nameArgument },
  Effect.fn("ignore")(function* ({ name }) {
    const inventory = yield* Inventory;
    // One line covers every item with that name.
    const items = new Map(
      (yield* undecided(name)).map((item) => [item.name, item])
    );
    for (const item of items.values()) {
      yield* inventory.ignore(item);
      yield* Console.log(`${item.name}: ignored from now on`);
    }
  })
).pipe(Command.withDescription("Stop reporting something"));

export const assign = Command.make(
  "assign",
  {
    names: Argument.String("name").pipe(
      Argument.withDescription("Apps or tools, as `hangar` shows them"),
      Argument.variadic({ min: 1 })
    ),
    to: Flag.String("to").pipe(
      Flag.withDescription("A profile like work, or all for every machine")
    ),
  },
  Effect.fn("assign")(function* ({ names, to }) {
    const lists = yield* Lists;
    const isValid: boolean = to === "all" || Schema.is(Profile)(to);
    if (!isValid) {
      return yield* new HangarError({
        message: `'${to}' is no name for a profile. Use lower case, like work.`,
      });
    }
    // The whole Brewfile, also what is for other machines only.
    const entries = yield* lists.brewfileEntries;
    const found = names.map((name) => ({
      kinds: (["app", "tool"] as const).filter((kind) =>
        entries.some(
          (entry) =>
            entry.kind === kind && shortName(entry.name) === shortName(name)
        )
      ),
      name,
    }));
    const unclear = found.find(({ kinds }) => kinds.length !== 1);
    if (unclear) {
      return yield* new HangarError({
        message:
          unclear.kinds.length === 0
            ? `no app or tool called '${unclear.name}' is in the Brewfile.`
            : `'${unclear.name}' is both an app and a tool. Edit the Brewfile instead.`,
      });
    }
    for (const { kinds, name } of found) {
      for (const kind of kinds) {
        yield* lists.assign(kind, name, to === "all" ? null : to);
      }
      yield* Console.log(`${name}: for ${to === "all" ? "every machine" : to}`);
    }
  })
).pipe(Command.withDescription("Say which profile an app or tool is for"));

export const profile = Command.make(
  "profile",
  {
    profiles: Argument.String("profile").pipe(
      Argument.withDescription("What this machine is for, like work"),
      Argument.withSchema(Profile),
      Argument.variadic()
    ),
  },
  Effect.fn("profile")(function* ({ profiles }) {
    const lists = yield* Lists;
    if (profiles.length > 0) {
      yield* lists.useProfiles([...new Set(profiles)]);
    }
    const here = yield* lists.profiles;
    yield* Console.log(
      here.length > 0
        ? `This machine is for: ${here.join(", ")}`
        : "This machine has no profile. Set one with: hangar profile private"
    );
  })
).pipe(Command.withDescription("Show or set the profiles of this machine"));
