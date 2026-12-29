import { Layer } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { AtomRpc } from "effect/reactivity";
import { RpcClient, RpcSerialization } from "effect/rpc";

import { HangarRpcs, rpcPath, tokenHeader } from "../../shared/rpc.ts";

export const token =
  document.querySelector<HTMLMetaElement>('meta[name="hangar-token"]')
    ?.content ?? "";

export class HangarClient extends AtomRpc.Service<HangarClient>()(
  "hangar/web/HangarClient",
  {
    group: HangarRpcs,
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
