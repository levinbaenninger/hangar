import { Effect, Ref, Schedule, Stream } from "effect";

import type { Task } from "../../shared/domain.ts";
import { HangarError, HangarRpcs } from "../../shared/rpc.ts";
import { Changes } from "../changes.ts";
import { Contents } from "../contents.ts";
import { Inventory } from "../inventory.ts";
import { Lists } from "../lists/lists.ts";
import { Icons } from "../mac/icons.ts";
import { Permission } from "../mac/permission.ts";
import { Network } from "../network/network.ts";
import { Setup } from "../setup.ts";
import { Sync } from "../sync.ts";
import { Shell } from "../system/shell.ts";
import { asEvents } from "../system/tasks.ts";
import type { Unreadable } from "../system/unreadable.ts";
import { Visitors } from "./visitors.ts";

const readable = <A, R>(
  effect: Effect.Effect<A, HangarError | Unreadable, R>
) =>
  effect.pipe(
    Effect.catchTag("Unreadable", (error) =>
      Effect.fail(new HangarError({ message: error.message }))
    )
  );

/** Answers the page. */
export const handlers = HangarRpcs.toLayer(
  Effect.gen(function* () {
    const changes = yield* Changes;
    const contents = yield* Contents;
    const icons = yield* Icons;
    const inventory = yield* Inventory;
    const network = yield* Network;
    const lists = yield* Lists;
    const permission = yield* Permission;
    const setup = yield* Setup;
    const shell = yield* Shell;
    const sync = yield* Sync;
    const visitors = yield* Visitors;
    const working = yield* Ref.make(false);

    const perform = (task: Task) => {
      switch (task._tag) {
        case "Install": {
          return setup.events;
        }
        case "Move": {
          return asEvents(shell, (run) => changes.move(task.apps, run));
        }
        case "Remove": {
          return asEvents(shell, (run) => changes.remove(task.items, run));
        }
        default: {
          return task satisfies never;
        }
      }
    };

    return HangarRpcs.of({
      Assign: ({ item: { kind, name }, profile }) =>
        kind === "app" || kind === "tool"
          ? readable(lists.assign(kind, name, profile))
          : Effect.fail(
              new HangarError({ message: `${name} can't have a profile.` })
            ),
      Icons: () => readable(icons.all),
      Ignore: (item) => readable(inventory.ignore(item)),
      Keep: (item) => readable(inventory.keep(item)),
      // Without Tailscale the page still works, and says what is wrong.
      Network: () =>
        network.overview.pipe(
          Effect.catchTag("Unreadable", (error) =>
            Effect.succeed({
              error: error.message,
              machines: [],
              name: "",
              ports: [],
              shares: [],
              warnings: [],
            })
          )
        ),
      OpenPermissions: () => readable(permission.openSettings),
      Overview: () => readable(inventory.overview),
      Perform: ({ task }) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const wasWorking = yield* Effect.acquireRelease(
              Ref.getAndSet(working, true),
              (before) => (before ? Effect.void : Ref.set(working, false))
            );
            return wasWorking
              ? Stream.fail(
                  new HangarError({
                    message: "Something else is still running.",
                  })
                )
              : perform(task).pipe(
                  Stream.mapError((error) =>
                    error._tag === "NotAllowed"
                      ? error
                      : new HangarError({ message: error.message })
                  )
                );
          })
        ),
      Read: (target) => readable(contents.read(target)),
      SharePort: ({ port }) => readable(network.share(port, "http")),
      StopSharing: ({ port }) => readable(network.stopSharing(port)),
      SyncProblems: () =>
        Stream.unwrap(
          visitors.visit.pipe(
            Effect.as(
              Stream.fromEffectSchedule(
                sync.problems,
                Schedule.spaced("15 seconds")
              )
            )
          )
        ),
      Undo: (line) => readable(lists.undo(line)),
      UseProfiles: ({ profiles }) => readable(lists.useProfiles(profiles)),
    });
  })
);
