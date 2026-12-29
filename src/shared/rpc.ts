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
export class HangarError extends Schema.TaggedError<
  HangarError,
  { readonly brand: unique symbol }
>()("HangarError", {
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
export const tokenHeader = "x-hangar-token";
export const rpcPath = "/rpc";
/** The page calls this when it is closed on purpose. */
export const leavePath = "/leave";

export class HangarRpcs extends RpcGroup.make(
  Rpc.make("Overview", { error: HangarError, success: Overview }),
  Rpc.make("Keep", { error: HangarError, payload: ItemKey, success: ListLine }),
  Rpc.make("Ignore", {
    error: HangarError,
    payload: ItemKey,
    success: ListLine,
  }),
  Rpc.make("Undo", { error: HangarError, payload: ListLine }),
  /** Says which profile wants an app or tool. Null is for every machine. */
  Rpc.make("Assign", {
    error: HangarError,
    payload: { item: ItemKey, profile: Schema.NullOr(Profile) },
  }),
  /** Says what this machine is used for. */
  Rpc.make("UseProfiles", {
    error: HangarError,
    payload: { profiles: Schema.Array(Profile) },
  }),
  /** Pictures of the installed apps, as data URLs by item id. */
  Rpc.make("Icons", {
    error: HangarError,
    success: Schema.Record(Schema.String, Schema.String),
  }),
  Rpc.make("Network", { error: HangarError, success: NetworkOverview }),
  /** Answers with the address for other machines. */
  Rpc.make("SharePort", {
    error: HangarError,
    payload: { port: PortNumber },
    success: Schema.String,
  }),
  Rpc.make("StopSharing", {
    error: HangarError,
    payload: { port: PortNumber },
  }),
  /** The page names what to do. Which commands that takes is decided here. */
  Rpc.make("Perform", {
    error: Schema.Union([HangarError, NotAllowed]),
    payload: { task: Task },
    stream: true,
    success: TaskEvent,
  }),
  Rpc.make("Read", {
    error: HangarError,
    payload: Readable,
    success: Contents,
  }),
  /** Opens the settings of macOS where an app gets that permission. */
  Rpc.make("OpenPermissions", { error: HangarError }),
  /** Why edits are not being saved or pushed, repeated for as long as the page is open. */
  Rpc.make("SyncProblems", {
    stream: true,
    success: Schema.Array(Schema.String),
  })
) {}
