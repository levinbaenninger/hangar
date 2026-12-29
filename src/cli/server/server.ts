import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

import { NodeHttpServer } from "@effect/platform-node";
import { Effect, FileSystem, Layer } from "effect";
import { HttpRouter, HttpServer, HttpServerResponse } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";

import { HangarRpcs, leavePath, rpcPath } from "../../shared/rpc.ts";
import { Machine } from "../system/machine.ts";
import { guard } from "./guard.ts";
import { handlers } from "./handlers.ts";
import { buildTime, runningFile } from "./open.ts";
import { Visitors } from "./visitors.ts";

const pageFile = fileURLToPath(new URL("hangar.html", import.meta.url));
const tokenPlaceholder = "%HANGAR_TOKEN%";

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

/** The usual address, so an old tab finds the page again. */
const usualPort = Number(process.env.HANGAR_PORT ?? 4747);

/** Serves the page to this machine only, until nobody needs it any more. */
export const serve = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const machine = yield* Machine;
  const token = randomBytes(24).toString("base64url");

  const rpc = RpcServer.layerHttp({
    group: HangarRpcs,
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
    yield* fs.makeDirectory(machine.at("~/.cache/hangar"), { recursive: true });
    yield* fs.writeFileString(file, JSON.stringify(running));
    yield* visitors.allGone;
    yield* fs.remove(file, { force: true });
  }).pipe(
    Effect.provide(
      server(usualPort).pipe(Layer.catchTag("ServeError", () => server(0)))
    )
  );
});
