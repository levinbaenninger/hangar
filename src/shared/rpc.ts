import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import {
  Contents,
  ItemKey,
  ListLine,
  NetworkOverview,
  Overview,
  PortNumber,
  Profile,
  Readable,
  Task,
  TaskEvent,
} from "./domain.ts";

/** Something the user should read, in words they can act on. */
export class DotError extends Schema.TaggedError<
  DotError,
  { readonly brand: unique symbol }
>()("DotError", {
  message: Schema.String,
}) {}

/** macOS lets only some apps change other apps, and this one is not among them. */
export class NotAllowed extends Schema.TaggedError<
  NotAllowed,
  { readonly brand: unique symbol }
>()("NotAllowed", {
  /** The app that needs the permission, when it is known. */
  app: Schema.String,
  message: Schema.String,
}) {}

/** The page sends this header with every call; see `cli/server/guard.ts`. */
export const tokenHeader = "x-dot-token";
export const rpcPath = "/rpc";
/** The page calls this when it is closed on purpose. */
export const leavePath = "/leave";

export class DotRpcs extends RpcGroup.make(
  Rpc.make("Overview", { error: DotError, success: Overview }),
  Rpc.make("Keep", { error: DotError, payload: ItemKey, success: ListLine }),
  Rpc.make("Ignore", { error: DotError, payload: ItemKey, success: ListLine }),
  Rpc.make("Undo", { error: DotError, payload: ListLine }),
  /** Says which profile wants an app or tool. Null is for every machine. */
  Rpc.make("Assign", {
    error: DotError,
    payload: { item: ItemKey, profile: Schema.NullOr(Profile) },
  }),
  /** Says what this machine is used for. */
  Rpc.make("UseProfiles", {
    error: DotError,
    payload: { profiles: Schema.Array(Profile) },
  }),
  /** Pictures of the installed apps, as data URLs by item id. */
  Rpc.make("Icons", {
    error: DotError,
    success: Schema.Record(Schema.String, Schema.String),
  }),
  Rpc.make("Network", { error: DotError, success: NetworkOverview }),
  /** Answers with the address for other machines. */
  Rpc.make("SharePort", {
    error: DotError,
    payload: { port: PortNumber },
    success: Schema.String,
  }),
  Rpc.make("StopSharing", {
    error: DotError,
    payload: { port: PortNumber },
  }),
  /** The page names what to do. Which commands that takes is decided here. */
  Rpc.make("Perform", {
    error: Schema.Union([DotError, NotAllowed]),
    payload: { task: Task },
    stream: true,
    success: TaskEvent,
  }),
  Rpc.make("Read", { error: DotError, payload: Readable, success: Contents }),
  /** Opens the settings of macOS where an app gets that permission. */
  Rpc.make("OpenPermissions", { error: DotError }),
  /** Why edits are not being saved or pushed, repeated for as long as the page is open. */
  Rpc.make("SyncProblems", {
    stream: true,
    success: Schema.Array(Schema.String),
  })
) {}
