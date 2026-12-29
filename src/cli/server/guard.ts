import { Effect } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { rpcPath, tokenHeader } from "../../shared/rpc.ts";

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
