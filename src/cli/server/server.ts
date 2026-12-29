import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

import { NodeHttpServer } from "@effect/platform-node";
import {
  Console,
  Context,
  Deferred,
  Effect,
  FileSystem,
  Layer,
  Option,
  Ref,
  Schedule,
  Schema,
  Stream,
} from "effect";
import type { Duration, Scope } from "effect";
import {
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";

import type { Task } from "../../shared/domain.ts";
import {
  DotError,
  DotRpcs,
  leavePath,
  rpcPath,
  tokenHeader,
} from "../../shared/rpc.ts";
import { Changes } from "../changes.ts";
import { Contents } from "../contents.ts";
import { Inventory } from "../inventory.ts";
import { Lists } from "../lists/lists.ts";
import { Icons } from "../mac/icons.ts";
import { Permission } from "../mac/permission.ts";
import { Network } from "../network/network.ts";
import { Setup } from "../setup.ts";
import { Sync } from "../sync.ts";
import { Machine } from "../system/machine.ts";
import { Shell } from "../system/shell.ts";
import type { Unreadable } from "../system/shell.ts";
import { asEvents } from "../system/tasks.ts";

const pageFile = fileURLToPath(new URL("dot.html", import.meta.url));
export const tokenPlaceholder = "%DOT_TOKEN%";

const pageHeaders = {
  "cache-control": "no-store",
  "content-security-policy": [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    "font-src data:",
    "img-src data:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; "),
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};

/**
 * The page can install software, so only the page itself may talk to it:
 * - the host check stops other sites that point their domain at this machine
 * - the token, which only the page is given, stops requests from other sites
 */
export const guard = (token: string) =>
  HttpRouter.middleware(
    (response) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const { headers } = request;
        const host = headers.host ?? "";
        const isLocal = /^127\.0\.0\.1:\d+$/u.test(host);
        const isOwn =
          headers.origin === undefined || headers.origin === `http://${host}`;
        // Every other address is a page, and all of them are the same file.
        const isCall =
          request.method !== "GET" || request.url.startsWith(rpcPath);
        if (!isLocal || !isOwn || (isCall && headers[tokenHeader] !== token)) {
          return HttpServerResponse.text("Not allowed", { status: 403 });
        }
        return yield* response;
      }),
    { global: true }
  );

const readable = <A, R>(effect: Effect.Effect<A, DotError | Unreadable, R>) =>
  effect.pipe(
    Effect.catchTag("Unreadable", (error) =>
      Effect.fail(new DotError({ message: error.message }))
    )
  );

/** Knows how many pages are open, and when the last one is gone for good. */
class Visitors extends Context.Service<
  Visitors,
  {
    /** Counts a page for as long as the scope is open. */
    readonly visit: Effect.Effect<void, never, Scope.Scope>;
    /** A page says goodbye. Without that, it lost its connection and may return. */
    readonly leave: Effect.Effect<void>;
    readonly allGone: Effect.Effect<void>;
  }
>()("dot/cli/Visitors") {
  static readonly layer = Layer.effect(
    Visitors,
    Effect.gen(function* () {
      const gone = yield* Deferred.make<undefined>();
      const pages = yield* Ref.make(0);
      const farewells = yield* Ref.make(0);
      const scope = yield* Effect.scope;

      const stopIfEmpty = Ref.get(pages).pipe(
        Effect.flatMap((count) =>
          count === 0 ? Deferred.succeed(gone, undefined) : Effect.void
        )
      );
      const later = (wait: Duration.Input) =>
        Effect.sleep(wait).pipe(
          Effect.andThen(stopIfEmpty),
          Effect.forkIn(scope)
        );

      const closed = Effect.gen(function* () {
        yield* Ref.update(pages, (count) => count - 1);
        // A tab that lost its connection, asleep or frozen, may come back much
        // later. Reloading says goodbye too, so give the page time to come back.
        yield* Effect.sleep("4 seconds");
        const saidGoodbye = (yield* Ref.getAndSet(farewells, 0)) > 0;
        yield* later(saidGoodbye ? "4 seconds" : "12 hours");
      }).pipe(Effect.forkIn(scope));

      yield* later("10 minutes");
      return Visitors.of({
        allGone: Deferred.await(gone),
        leave: Ref.update(farewells, (count) => count + 1),
        visit: Effect.acquireRelease(
          Ref.update(pages, (count) => count + 1),
          () => closed
        ),
      });
    })
  );
}

/** Answers the page. */
const handlers = DotRpcs.toLayer(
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

    return DotRpcs.of({
      Assign: ({ item: { kind, name }, profile }) =>
        kind === "app" || kind === "tool"
          ? readable(lists.assign(kind, name, profile))
          : Effect.fail(
              new DotError({ message: `${name} can't have a profile.` })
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
                  new DotError({ message: "Something else is still running." })
                )
              : perform(task).pipe(
                  Stream.mapError((error) =>
                    error._tag === "NotAllowed"
                      ? error
                      : new DotError({ message: error.message })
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

const html = (token: string) =>
  HttpRouter.add(
    "GET",
    "/*",
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const page = yield* fs.readFileString(pageFile);
      return HttpServerResponse.text(page.replace(tokenPlaceholder, token), {
        contentType: "text/html; charset=utf-8",
        headers: pageHeaders,
      });
    })
  );

const leave = HttpRouter.add(
  "POST",
  leavePath,
  Visitors.use((visitors) => visitors.leave).pipe(
    Effect.as(HttpServerResponse.empty())
  )
);

/** Where the running page is, for the next `dot open`. */
const Running = Schema.Struct({
  /** When the program was built. An older one has to make room. */
  build: Schema.Finite,
  pid: Schema.Int,
  url: Schema.String,
});
const RunningJson = Schema.fromJsonString(Running);
const runningFile = "~/.cache/dot/page.json";

const program = import.meta.filename;
const buildTime = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const { mtime } = yield* fs.stat(program);
  return Option.match(mtime, {
    onNone: () => 0,
    onSome: (at) => at.getTime(),
  });
}).pipe(Effect.orElseSucceed(() => 0));

/** The usual address, so an old tab finds the page again. */
const usualPort = Number(process.env.DOT_PORT ?? 4747);

/** Serves the page to this machine only, until nobody needs it any more. */
export const serve = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const machine = yield* Machine;
  const token = randomBytes(24).toString("base64url");

  const rpc = RpcServer.layerHttp({
    group: DotRpcs,
    path: rpcPath,
    protocol: "http",
  }).pipe(Layer.provide(handlers), Layer.provide(RpcSerialization.layerNdjson));
  const server = (port: number) =>
    HttpRouter.serve(Layer.mergeAll(html(token), leave, rpc, guard(token)), {
      disableListenLog: true,
      disableLogger: true,
    }).pipe(
      Layer.provideMerge(Visitors.layer),
      Layer.provideMerge(
        NodeHttpServer.layer(createServer, {
          gracefulShutdownTimeout: "1 second",
          host: "127.0.0.1",
          port,
        })
      )
    );

  yield* Effect.gen(function* () {
    const { address } = yield* HttpServer.HttpServer;
    const visitors = yield* Visitors;
    const url = `http://127.0.0.1:${"port" in address ? address.port : ""}/`;
    const file = machine.at(runningFile);
    const running = { build: yield* buildTime, pid: process.pid, url };
    yield* fs.makeDirectory(machine.at("~/.cache/dot"), { recursive: true });
    yield* fs.writeFileString(file, JSON.stringify(running));
    yield* visitors.allGone;
    yield* fs.remove(file, { force: true });
  }).pipe(
    Effect.provide(
      server(usualPort).pipe(Layer.catchTag("ServeError", () => server(0)))
    )
  );
});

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
  return page.includes('name="dot-token"')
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
    return yield* new DotError({
      message: "the page did not start. Run `dot serve` to see why.",
    });
  }
  const { url } = running.value;
  yield* Console.log(url);
  if (options.browser) {
    yield* shell.attached(machine.isMac ? "open" : "xdg-open", url);
  }
});
