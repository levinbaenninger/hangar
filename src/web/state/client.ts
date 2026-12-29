import { Layer } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { AtomRpc } from "effect/reactivity";
import { RpcClient, RpcSerialization } from "effect/rpc";

import { DotRpcs, rpcPath, tokenHeader } from "../../shared/rpc.ts";

export const token =
  document.querySelector<HTMLMetaElement>('meta[name="dot-token"]')?.content ??
  "";

export class DotClient extends AtomRpc.Service<DotClient>()(
  "dot/web/DotClient",
  {
    group: DotRpcs,
    protocol: RpcClient.layerProtocolHttp({
      transformClient: HttpClient.mapRequest(
        HttpClientRequest.setHeader(tokenHeader, token)
      ),
      url: rpcPath,
    }).pipe(
      Layer.provide([RpcSerialization.layerNdjson, FetchHttpClient.layer])
    ),
  }
) {}
