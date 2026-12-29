import { Console, Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { Kind, kindTitles } from "../../shared/domain.ts";
import type { Overview, TrackedFile } from "../../shared/domain.ts";
import { Inventory } from "../inventory.ts";

const listable = [...Kind.literals, "file", "other"] as const;

const fileState = ({ only, type }: TrackedFile) => {
  if (only !== "") {
    return "away";
  }
  return type === "absent" ? "missing" : "listed";
};

/** One flat list, so programs can filter it without knowing the pages. */
const toList = ({ files, otherApps, sections }: Overview) => [
  ...sections
    .flatMap(({ items }) => items)
    // The page alone uses these two.
    .map(({ keep: _keep, remove: _remove, ...item }) => item),
  ...files.map((file) => ({
    changedAt:
      file.changedAt === null ? null : new Date(file.changedAt).toISOString(),
    kind: "file" as const,
    name: file.path,
    only: file.only,
    origin: file.origin,
    state: fileState(file),
    type: file.type,
  })),
  ...otherApps.map(({ cask, isFromStore, name }) => ({
    homebrew: cask?.name ?? null,
    hurdle: cask?.hurdle ?? null,
    isFromStore,
    kind: "other" as const,
    name,
    state: "unmanaged",
  })),
];

export const list = Command.make(
  "list",
  {
    json: Flag.Boolean("json").pipe(
      Flag.withDescription("Everything that is known, for programs"),
      Flag.withDefault(false)
    ),
    kind: Argument.Literals("kind", listable).pipe(
      Argument.withDescription(`One of ${listable.join(", ")}`),
      Argument.optional
    ),
  },
  Effect.fn("list")(function* (options) {
    const inventory = yield* Inventory;
    const overview = yield* inventory.overview;
    const isWanted = ({ kind }: { readonly kind: string }) =>
      Option.getOrElse(options.kind, () => kind) === kind;
    for (const { error, kind } of overview.sections.filter(isWanted)) {
      if (error !== null) {
        yield* Console.error(
          `hangar: could not check ${kindTitles[kind]}: ${error}`
        );
      }
    }
    const entries = toList(overview).filter(isWanted);
    yield* Console.log(
      options.json
        ? JSON.stringify(entries, null, 2)
        : entries
            .map(({ kind, name, state }) =>
              [kind.padEnd(7), state.padEnd(10), name].join(" ")
            )
            .join("\n")
    );
  })
).pipe(Command.withDescription("List what is installed, tracked or missing"));
