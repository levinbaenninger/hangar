import { Schema } from "effect";

/** A source could not be read, so nothing can be said about what it holds. */
export class Unreadable extends Schema.TaggedError<
  Unreadable,
  { readonly brand: unique symbol }
>()("Unreadable", {
  message: Schema.String,
}) {}

/** Puts the name of the source in front of what went wrong. */
export const unreadable =
  (source: string) => (error: { readonly message: string }) =>
    new Unreadable({ message: `${source}: ${error.message}` });
