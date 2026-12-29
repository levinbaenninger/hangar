import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";

import { guard } from "../src/cli/server/guard.ts";
import { rpcPath, tokenHeader } from "../src/shared/rpc.ts";

const send = Effect.fnUntraced(function* (
  path: string,
  headers: Record<string, string>
) {
  const routes = Layer.mergeAll(
    HttpRouter.add("*", "/*", HttpServerResponse.text("ok")),
    guard("secret")
  );
  const { dispose, handler } = HttpRouter.toWebHandler(routes, {
    disableLogger: true,
  });
  const response = yield* Effect.promise(
    async () =>
      await handler(new Request(`http://127.0.0.1:4000${path}`, { headers }))
  );
  yield* Effect.promise(dispose);
  return response.status;
});

const host = "127.0.0.1:4000";

describe("only the page itself may talk to Hangar", () => {
  it.effect.each([
    ["the page", "/", { host }, 200],
    ["a page further in", "/skills?open=x", { host }, 200],
    ["a call from the page", rpcPath, { host, [tokenHeader]: "secret" }, 200],
    ["a call without the token", rpcPath, { host }, 403],
    [
      "a call with a wrong token",
      rpcPath,
      { host, [tokenHeader]: "guess" },
      403,
    ],
    [
      "another site",
      rpcPath,
      { host, origin: "https://evil.example", [tokenHeader]: "secret" },
      403,
    ],
    [
      "a site pointing its domain here",
      "/",
      { host: "evil.example:4000" },
      403,
    ],
  ] as const)("%s", ([, path, headers, status]) =>
    Effect.gen(function* () {
      expect(yield* send(path, headers)).toBe(status);
    })
  );
});
