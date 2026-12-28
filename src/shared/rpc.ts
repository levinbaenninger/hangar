import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { ItemKey, ListLine, Overview, SetupEvent } from "./domain.ts";

/** Something the user should read, in words they can act on. */
export class DotError extends Schema.TaggedError<
  DotError,
  { readonly brand: unique symbol }
>()("DotError", {
  message: Schema.String,
}) {}

/** The page sends this header with every call; see `cli/page.ts`. */
export const tokenHeader = "x-dot-token";
export const rpcPath = "/rpc";

export class DotRpcs extends RpcGroup.make(
  Rpc.make("Overview", { error: DotError, success: Overview }),
  Rpc.make("Keep", { error: DotError, payload: ItemKey, success: ListLine }),
  Rpc.make("Ignore", { error: DotError, payload: ItemKey, success: ListLine }),
  Rpc.make("Undo", { error: DotError, payload: ListLine }),
  Rpc.make("Install", { error: DotError, stream: true, success: SetupEvent }),
  /** Why edits are not being saved or pushed, repeated for as long as the page is open. */
  Rpc.make("SyncProblems", {
    stream: true,
    success: Schema.Array(Schema.String),
  })
) {}
