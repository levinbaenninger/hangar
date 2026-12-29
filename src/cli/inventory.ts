import { Context, Effect, FileSystem, Layer, Result } from "effect";

import { Kind, shortName } from "../shared/domain.ts";
import type {
  Item,
  ItemKey,
  ItemState,
  ListLine,
  Overview,
  Section,
  TrackedFile,
} from "../shared/domain.ts";
import { HangarError } from "../shared/rpc.ts";
import type { Notes } from "./kinds/kind.ts";
import { Kinds } from "./kinds/kinds.ts";
import { removalOf, stateOf } from "./kinds/state.ts";
import { listedId } from "./lists/limits.ts";
import { Lists } from "./lists/lists.ts";
import { agentsLine } from "./lists/toml.ts";
import { Apps } from "./mac/apps.ts";
import { changedAt } from "./system/files.ts";
import { Machine } from "./system/machine.ts";
import { byName } from "./system/names.ts";
import type { Unreadable } from "./system/unreadable.ts";

/** What is installed, compared with what the lists say. */
export class Inventory extends Context.Service<
  Inventory,
  {
    /** Everything by kind, without what takes a while to find out. */
    readonly sections: Effect.Effect<readonly Section[], Unreadable>;
    /** The same in one list. */
    readonly items: Effect.Effect<readonly Item[], Unreadable>;
    /** All there is to show, with descriptions. */
    readonly overview: Effect.Effect<Overview, Unreadable>;
    /** Puts an installed item on its list and says which line that was. */
    readonly keep: (
      item: ItemKey
    ) => Effect.Effect<ListLine, HangarError | Unreadable>;
    readonly ignore: (
      item: ItemKey
    ) => Effect.Effect<ListLine, HangarError | Unreadable>;
  }
>()("hangar/cli/Inventory") {
  static readonly layer = Layer.effect(
    Inventory,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const apps = yield* Apps;
      const kinds = yield* Kinds;
      const lists = yield* Lists;
      const machine = yield* Machine;

      const section = Effect.fnUntraced(function* (kind: Kind, ignored: Notes) {
        const { find, keepLine, relate } = kinds[kind];
        const result = yield* Effect.result(find);
        if (Result.isFailure(result)) {
          return {
            error: result.failure.message,
            items: [],
            kind,
          } satisfies Section;
        }
        const { installed, wanted } = result.success;
        const {
          extras = [],
          hosts = {},
          origins = {},
        } = relate ? yield* relate(installed) : {};
        const limits = yield* lists.limits;
        const here = [
          ...new Set([...Object.keys(wanted), ...Object.keys(installed)]),
        ];
        const known = new Set(here.map((name) => listedId({ kind, name })));
        const away = [...limits]
          .filter(([id, limit]) => limit.kind === kind && !known.has(id))
          // Homebrew lists installed apps without their tap, but tools with it.
          .map(([, { name }]) => (kind === "app" ? shortName(name) : name));
        const items = yield* Effect.forEach(
          [...here, ...away].toSorted(byName),
          Effect.fnUntraced(function* (name) {
            const limit = limits.get(listedId({ kind, name }));
            const state = stateOf(name, {
              hosts,
              ignored,
              installed,
              isLimited: limit !== undefined,
              wanted,
            });
            const source = installed[name] ?? "";
            const notes: Partial<Record<ItemState, string>> = {
              ignored: ignored[name] ?? "",
              included: `Comes with ${hosts[name] ?? "an app"}`,
            };
            return {
              about: "",
              homepage: null,
              keep: yield* keepLine(name),
              kind,
              name,
              note: notes[state] ?? ((wanted[name] ?? "") || source),
              only: limit?.only ?? "",
              origin: origins[shortName(name)] ?? "",
              profile: limit?.profile ?? null,
              remove: removalOf(kind, state, source),
              state,
              title: name,
            } satisfies Item;
          })
        );
        return {
          error: null,
          items: [...items, ...extras],
          kind,
        } satisfies Section;
      });

      /** The same with descriptions, which are looked up at the same time. */
      const describedSection = Effect.fnUntraced(function* (
        kind: Kind,
        ignored: Notes
      ) {
        const [found, describe] = yield* Effect.all(
          [
            section(kind, ignored),
            // Without descriptions the rest is still worth showing.
            kinds[kind].describe?.pipe(Effect.orElseSucceed(() => null)) ??
              Effect.succeed(null),
          ],
          { concurrency: "unbounded" }
        );
        return {
          ...found,
          items: describe
            ? yield* Effect.forEach(found.items, describe)
            : found.items,
        } satisfies Section;
      });

      const everyKind = (
        look: (kind: Kind, ignored: Notes) => Effect.Effect<Section, Unreadable>
      ) =>
        lists.agents.pipe(
          Effect.flatMap(({ ignore }) =>
            Effect.forEach(Kind.literals, (kind) => look(kind, ignore), {
              concurrency: "unbounded",
            })
          )
        );
      const sections = everyKind(section);

      const files = lists.trackedFiles.pipe(
        Effect.flatMap(
          Effect.forEach(({ only, origin, path }) => {
            const absent: TrackedFile = {
              changedAt: null,
              only,
              origin,
              path,
              type: "absent",
            };
            // A file of that name here has nothing to do with the tracked one.
            if (only !== "") {
              return Effect.succeed(absent);
            }
            return fs.stat(machine.at(path)).pipe(
              Effect.map((info): TrackedFile =>
                info.type === "File"
                  ? { ...absent, changedAt: changedAt(info), type: "file" }
                  : { ...absent, type: "folder" }
              ),
              Effect.orElseSucceed(() => absent)
            );
          })
        )
      );

      const overview = Effect.gen(function* () {
        const [described, tracked, others] = yield* Effect.all(
          [
            everyKind(describedSection),
            files,
            apps.others.pipe(Effect.orElseSucceed(() => [])),
          ],
          { concurrency: "unbounded" }
        );
        const here = yield* lists.profiles;
        const used = [...(yield* lists.limits).values()].flatMap(
          ({ profile }) => profile ?? []
        );
        return {
          files: tracked,
          host: machine.host,
          otherApps: others,
          profiles: {
            all: [...new Set(["private", "work", ...used, ...here])],
            here,
          },
          sections: described,
        } satisfies Overview;
      });

      /** Only what is installed and undecided can be put on a list. */
      const undecided = Effect.fnUntraced(function* (target: ItemKey) {
        const { kind, name } = target;
        const { ignore: ignored } = yield* lists.agents;
        const { installed, wanted } = yield* kinds[kind].find;
        if (!(name in installed) || name in wanted || name in ignored) {
          return yield* new HangarError({
            message: `${name} is no longer waiting for a decision.`,
          });
        }
        const profile = (yield* lists.limits).get(listedId(target))?.profile;
        if (typeof profile === "string") {
          return yield* new HangarError({
            message: `${name} is on the list for ${profile} already.`,
          });
        }
      });

      const keep = Effect.fn("Inventory.keep")(function* (target: ItemKey) {
        yield* undecided(target);
        const line = yield* kinds[target.kind].keepLine(target.name);
        if (typeof line === "string") {
          return yield* new HangarError({ message: `${target.name}: ${line}` });
        }
        yield* lists.write(line);
        return line;
      });

      const ignore = Effect.fn("Inventory.ignore")(function* (target: ItemKey) {
        yield* undecided(target);
        const line = agentsLine("ignore", target.name, "");
        yield* lists.write(line);
        return line;
      });

      return Inventory.of({
        ignore,
        items: sections.pipe(
          Effect.map((all) => all.flatMap(({ items }) => items))
        ),
        keep,
        overview,
        sections,
      });
    })
  );
}
