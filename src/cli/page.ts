import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

import { NodeHttpServer } from "@effect/platform-node";
import {
  Console,
  Deferred,
  Effect,
  FileSystem,
  Layer,
  Ref,
  Schedule,
  Stream,
} from "effect";
import {
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";

import { DotError, DotRpcs, rpcPath, tokenHeader } from "../shared/rpc.ts";
import { Icons } from "./icons.ts";
import { Inventory } from "./inventory.ts";
import { Lists } from "./lists.ts";
import { Machine } from "./machine.ts";
import { Network } from "./network.ts";
import { Setup } from "./setup.ts";
import { Shell } from "./shell.ts";
import type { Unreadable } from "./shell.ts";
import { Sync } from "./sync.ts";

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
        const isCall = request.url.startsWith(rpcPath);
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

/** Answers the page. `closed` is completed when no page has been open for a while. */
export const handlers = (closed: Deferred.Deferred<undefined>) =>
  DotRpcs.toLayer(
    Effect.gen(function* () {
      const icons = yield* Icons;
      const inventory = yield* Inventory;
      const network = yield* Network;
      const lists = yield* Lists;
      const setup = yield* Setup;
      const sync = yield* Sync;
      const pages = yield* Ref.make(0);
      const installing = yield* Ref.make(false);

      // Reloading closes the page for a moment too, so wait before stopping.
      const pageClosed = Ref.updateAndGet(pages, (count) => count - 1).pipe(
        Effect.andThen(Effect.sleep("8 seconds")),
        Effect.andThen(Ref.get(pages)),
        Effect.flatMap((count) =>
          count === 0 ? Deferred.succeed(closed, undefined) : Effect.void
        ),
        Effect.forkDetach
      );

      return DotRpcs.of({
        Icons: () => readable(icons.all),
        Ignore: (item) => readable(inventory.ignore(item)),
        Install: () =>
          Stream.unwrap(
            Effect.gen(function* () {
              const busy = yield* Effect.acquireRelease(
                Ref.getAndSet(installing, true),
                (wasBusy) => Ref.set(installing, wasBusy)
              );
              return busy
                ? Stream.fail(
                    new DotError({
                      message: "Something is being installed already.",
                    })
                  )
                : setup.events.pipe(
                    Stream.mapError(
                      (error) => new DotError({ message: error.message })
                    )
                  );
            })
          ),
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
        Overview: () => readable(inventory.overview),
        SharePort: ({ port }) => readable(network.share(port, "http")),
        StopSharing: ({ port }) => readable(network.stopSharing(port)),
        SyncProblems: () =>
          Stream.unwrap(
            Effect.acquireRelease(
              Ref.update(pages, (count) => count + 1),
              () => pageClosed
            ).pipe(
              Effect.as(
                Stream.fromEffectSchedule(
                  sync.problems,
                  Schedule.spaced("5 seconds")
                )
              )
            )
          ),
        Undo: (line) => readable(lists.undo(line)),
      });
    })
  );

const html = (token: string) =>
  HttpRouter.add(
    "GET",
    "/",
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const page = yield* fs.readFileString(pageFile);
      return HttpServerResponse.text(page.replace(tokenPlaceholder, token), {
        contentType: "text/html; charset=utf-8",
        headers: pageHeaders,
      });
    })
  );

/** Serves the page to this machine only, until it is closed. */
export const open = Effect.fn("open")(function* (options: {
  readonly browser: boolean;
}) {
  const machine = yield* Machine;
  const shell = yield* Shell;
  const closed = yield* Deferred.make<undefined>();
  const token = randomBytes(24).toString("base64url");

  const rpc = RpcServer.layerHttp({
    group: DotRpcs,
    path: rpcPath,
    protocol: "http",
  }).pipe(
    Layer.provide(handlers(closed)),
    Layer.provide(RpcSerialization.layerNdjson)
  );
  const server = HttpRouter.serve(
    Layer.mergeAll(html(token), rpc, guard(token)),
    {
      disableListenLog: true,
      disableLogger: true,
    }
  ).pipe(
    Layer.provideMerge(
      NodeHttpServer.layer(createServer, {
        gracefulShutdownTimeout: "1 second",
        host: "127.0.0.1",
        port: 0,
      })
    )
  );

  yield* Effect.gen(function* () {
    const { address } = yield* HttpServer.HttpServer;
    const url = `http://127.0.0.1:${"port" in address ? address.port : ""}/`;
    yield* Console.log(`${url}\nClose the page or press Ctrl+C to stop.`);
    if (options.browser) {
      yield* shell.attached(machine.isMac ? "open" : "xdg-open", url);
    }
    yield* Deferred.await(closed);
  }).pipe(Effect.provide(server));
});
