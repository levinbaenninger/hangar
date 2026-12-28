import { Schema } from "effect";

export const Kind = Schema.Literals([
  "app",
  "tool",
  "skill",
  "plugin",
  "mcp",
  "npm",
]);
export type Kind = typeof Kind.Type;

export const kindTitles: Record<Kind, string> = {
  app: "Apps",
  mcp: "MCP servers",
  npm: "npm tools",
  plugin: "Claude plugins",
  skill: "Skills",
  tool: "Command line tools",
};

/**
 * - `listed`: on a list and installed
 * - `missing`: on a list, not installed
 * - `unlisted`: installed, on no list, waiting for a decision
 * - `ignored`: installed, and the user said it needs no list
 */
export const ItemState = Schema.Literals([
  "listed",
  "missing",
  "unlisted",
  "ignored",
]);
export type ItemState = typeof ItemState.Type;

/** One line in one of the lists. Adding and undoing both work on these. */
export class ListLine extends Schema.Class<
  ListLine,
  { readonly brand: unique symbol }
>("ListLine")({
  file: Schema.Literals(["Brewfile", "agents.toml"]),
  line: Schema.String,
}) {}

export const Item = Schema.Struct({
  /** What it is, in one sentence. Empty when nobody says. */
  about: Schema.String,
  homepage: Schema.NullOr(Schema.String),
  /** The line that puts it on its list, or why dot can't write one. */
  keep: Schema.Union([ListLine, Schema.String]),
  kind: Kind,
  name: Schema.String,
  /** Where it comes from, its version, or why it is ignored. */
  note: Schema.String,
  state: ItemState,
  /** The command that removes it, when there is one. */
  uninstall: Schema.NullOr(Schema.String),
});
export type Item = typeof Item.Type;

export const Section = Schema.Struct({
  /** Set when this kind could not be checked. `items` is empty then. */
  error: Schema.NullOr(Schema.String),
  items: Schema.Array(Item),
  kind: Kind,
});
export type Section = typeof Section.Type;

export const TrackedFile = Schema.Struct({
  /** When a file last changed. Null for a folder, or when it is not here. */
  changedAt: Schema.NullOr(Schema.Finite),
  path: Schema.String,
  type: Schema.Literals(["file", "folder", "absent"]),
});
export type TrackedFile = typeof TrackedFile.Type;

export const Overview = Schema.Struct({
  files: Schema.Array(TrackedFile),
  host: Schema.String,
  /** Apps Homebrew did not install: App Store, Apple, or downloaded by hand. */
  otherApps: Schema.Array(Schema.String),
  sections: Schema.Array(Section),
});
export type Overview = typeof Overview.Type;

export const ItemKey = Schema.Struct({ kind: Kind, name: Schema.String });
export type ItemKey = typeof ItemKey.Type;

/** What happens while things are being installed. */
export const SetupEvent = Schema.TaggedUnion({
  Failed: { command: Schema.String },
  Finished: { failed: Schema.Array(Schema.String) },
  Output: { line: Schema.String },
  Started: { command: Schema.String },
});
export type SetupEvent = typeof SetupEvent.Type;
