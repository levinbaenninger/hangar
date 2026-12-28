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
  file: Schema.Literals(["Brewfile", "agents.toml", "shares.toml"]),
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
  /** The name people know it by, such as "Visual Studio Code". */
  title: Schema.String,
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

export const Protocol = Schema.Literals(["http", "https"]);
export type Protocol = typeof Protocol.Type;

export const PortNumber = Schema.Int.pipe(
  Schema.check(Schema.isBetween({ maximum: 65_535, minimum: 1 }))
);

/** A port that other machines can open through Tailscale. */
export const Share = Schema.Struct({
  /** False when it is on the list of this machine but not shared right now. */
  active: Schema.Boolean,
  machine: Schema.String,
  /** True when it is in shares.toml, so `dot apply` brings it back. */
  onList: Schema.Boolean,
  port: PortNumber,
  /** What answers there. Empty when nothing says. */
  program: Schema.String,
  protocol: Protocol,
  url: Schema.String,
});
export type Share = typeof Share.Type;

/** A port a program listens on here. */
export const LocalPort = Schema.Struct({
  /** True for ports of installed apps, which are rarely worth sharing. */
  isApp: Schema.Boolean,
  port: PortNumber,
  program: Schema.String,
  /** The address for other machines, when the program listens beyond localhost. */
  url: Schema.NullOr(Schema.String),
});
export type LocalPort = typeof LocalPort.Type;

export const Peer = Schema.Struct({
  isSelf: Schema.Boolean,
  /** After this the machine drops off Tailscale. Null when it never does. */
  keyExpiry: Schema.NullOr(Schema.Finite),
  lastSeen: Schema.NullOr(Schema.Finite),
  name: Schema.String,
  online: Schema.Boolean,
  os: Schema.String,
});
export type Peer = typeof Peer.Type;

/** Whole days until a key expires, never negative. Infinity when it does not. */
export const daysUntil = (at: number | null, now: number) =>
  at === null
    ? Number.POSITIVE_INFINITY
    : Math.max(0, Math.floor((at - now) / 86_400_000));

export const NetworkOverview = Schema.Struct({
  /** Set when Tailscale is missing, off or signed out. The rest is empty then. */
  error: Schema.NullOr(Schema.String),
  machines: Schema.Array(Peer),
  /** The name of this machine on Tailscale. */
  name: Schema.String,
  ports: Schema.Array(LocalPort),
  shares: Schema.Array(Share),
  /** What Tailscale itself complains about. */
  warnings: Schema.Array(Schema.String),
});
export type NetworkOverview = typeof NetworkOverview.Type;
