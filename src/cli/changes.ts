import { Context, Effect, Layer } from "effect";

import { itemId } from "../shared/domain.ts";
import type { Item, ItemKey, Kind } from "../shared/domain.ts";
import { DotError } from "../shared/rpc.ts";
import type { NotAllowed } from "../shared/rpc.ts";
import { Inventory } from "./inventory.ts";
import { Lists } from "./lists/lists.ts";
import { Permission } from "./mac/permission.ts";
import type { Command } from "./system/shell.ts";
import type { Run } from "./system/tasks.ts";
import type { Unreadable } from "./system/unreadable.ts";

type Failure = DotError | NotAllowed | Unreadable;

/** The commands that uninstall things of one kind. */
const uninstall = (
  kind: Exclude<Kind, "mcp">,
  names: readonly string[]
): readonly Command[] => {
  switch (kind) {
    case "app": {
      return names.map((name) => ["brew", "uninstall", "--cask", name]);
    }
    case "tool": {
      return names.map((name) => ["brew", "uninstall", "--formula", name]);
    }
    case "skill": {
      return [
        ["npx", "-y", "skills@latest", "remove", ...names, "--global", "--yes"],
      ];
    }
    case "plugin": {
      return names.map((name) => [
        "claude",
        "plugin",
        "uninstall",
        "--scope",
        "user",
        name,
      ]);
    }
    case "npm": {
      return names.map((name) => ["vp", "remove", "-g", name]);
    }
    default: {
      return kind satisfies never;
    }
  }
};

/** What Homebrew needs to hear when an app is there already. */
const flags = {
  adopt: ["--adopt"],
  install: [],
  replace: ["--force"],
} as const;

/** Uninstalls things, and hands apps over to Homebrew. */
export class Changes extends Context.Service<
  Changes,
  {
    /** Uninstalls what is here, and takes it off its list once it is gone. */
    readonly remove: (
      items: readonly ItemKey[],
      run: Run
    ) => Effect.Effect<void, Failure>;
    /** Homebrew takes over apps as they are, and they go on the list. */
    readonly move: (
      apps: readonly string[],
      run: Run
    ) => Effect.Effect<void, Failure>;
  }
>()("dot/cli/Changes") {
  static readonly layer = Layer.effect(
    Changes,
    Effect.gen(function* () {
      const inventory = yield* Inventory;
      const lists = yield* Lists;
      const permission = yield* Permission;

      /** Only what dot itself found, so nothing else ends up in a command. */
      const known = Effect.fnUntraced(function* (keys: readonly ItemKey[]) {
        const sections = yield* inventory.sections;
        const all = new Map(
          sections
            .flatMap((section) => section.items)
            .map((item) => [itemId(item), item])
        );
        return yield* Effect.forEach(
          keys,
          Effect.fnUntraced(function* (key) {
            const item = all.get(itemId(key));
            if (!item) {
              return yield* new DotError({
                message: `${key.name} is neither installed nor on a list.`,
              });
            }
            // Commands would take such a name for an option.
            if (key.name.startsWith("-")) {
              return yield* new DotError({
                message: `${key.name} has to be removed by hand.`,
              });
            }
            if (item.remove === null) {
              return yield* new DotError({
                message: `${key.name} came with something else. Remove that instead.`,
              });
            }
            return item;
          })
        );
      });

      /** One ignored name covers everything called that. */
      const forgetIgnored = Effect.fnUntraced(function* (
        gone: readonly Item[]
      ) {
        const names = new Set(
          gone
            .filter(({ state }) => state === "ignored")
            .map(({ name }) => name)
        );
        if (names.size === 0) {
          return;
        }
        const left = (yield* inventory.sections)
          .flatMap((section) => section.items)
          .map(({ name }) => name);
        for (const name of names.difference(new Set(left))) {
          yield* lists.drop("ignore", name);
        }
      });

      const removals = (kind: Kind, names: readonly string[]) => {
        if (kind === "mcp") {
          return inventory.serverRemovals(names);
        }
        return Effect.succeed(names.length === 0 ? [] : uninstall(kind, names));
      };

      const removeKind = Effect.fnUntraced(function* (
        kind: Kind,
        items: readonly Item[],
        run: Run
      ) {
        const here = yield* inventory.present(kind);
        const names = items
          .map(({ name }) => name)
          .filter((name) => here.has(name));
        const commands = yield* removals(kind, names);
        for (const command of commands) {
          yield* run(...command);
        }
        // Some commands say they worked without doing anything, so look again.
        const left = yield* inventory.present(kind);
        const gone = items.filter(({ name }) => !left.has(name));
        for (const { name, state } of gone) {
          // Otherwise a line with this name is there for another machine.
          if (state === "listed" || state === "missing") {
            yield* lists.drop(kind, name);
          }
        }
        yield* forgetIgnored(gone);
        return items.filter(({ name }) => left.has(name));
      });

      const remove = Effect.fn("Changes.remove")(function* (
        keys: readonly ItemKey[],
        run: Run
      ) {
        const items = yield* known(keys);
        const apps = items.filter(
          ({ kind, remove: how }) => kind === "app" && how === "uninstall"
        );
        if (apps.length > 0) {
          const paths = yield* inventory.appPaths;
          yield* permission.toChange(
            apps.flatMap((item) => paths[itemId(item)] ?? [])
          );
        }
        const left: Item[] = [];
        for (const [kind, some] of Map.groupBy(items, (item) => item.kind)) {
          left.push(...(yield* removeKind(kind, some, run)));
        }
        if (left.length > 0) {
          const names = left.map(({ name }) => name).join(", ");
          return yield* new DotError({
            message: `Still installed, and still on its list: ${names}.`,
          });
        }
      }, Effect.ensuring(inventory.forget));

      const move = Effect.fn("Changes.move")(function* (
        names: readonly string[],
        run: Run
      ) {
        const others = yield* inventory.otherApps;
        const casks = yield* Effect.forEach(
          names,
          Effect.fnUntraced(function* (name) {
            const cask = others.find((app) => app.name === name)?.cask;
            if (!cask) {
              return yield* new DotError({
                message: `Homebrew has no app that is surely ${name}.`,
              });
            }
            if (cask.hurdle !== null) {
              return yield* new DotError({
                message: `${name}: ${cask.hurdle}`,
              });
            }
            return { ...cask, app: name };
          })
        );
        // An installer runs as root, which may change any app.
        const changed = casks.filter(({ way }) => way !== "install");
        if (changed.length > 0) {
          const paths = yield* inventory.appPaths;
          yield* permission.toChange(
            changed.flatMap(({ app }) => paths[`other ${app}`] ?? [])
          );
        }
        for (const { name: cask, way } of casks) {
          if (yield* run("brew", "install", "--cask", ...flags[way], cask)) {
            yield* inventory.forget;
            yield* (
              inventory
                .keep({ kind: "app", name: cask })
                // It was on the list already, and is what the list asked for.
                .pipe(Effect.catchTag("DotError", () => Effect.void))
            );
          }
        }
      }, Effect.ensuring(inventory.forget));

      return Changes.of({ move, remove });
    })
  );
}
