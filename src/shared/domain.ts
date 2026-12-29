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

/** `opentunnel` for `anomalyco/tap/opentunnel`. */
export const shortName = (name: string) =>
  name.slice(name.lastIndexOf("/") + 1);

/**
 * - `listed`: on a list and installed
 * - `missing`: on a list, not installed
 * - `unlisted`: installed, on no list, waiting for a decision
 * - `ignored`: installed, and the user said it needs no list
 * - `included`: comes with an app or a plugin, so there is nothing to decide
 * - `elsewhere`: installed, but its list wants it for other machines only
 * - `away`: not installed, as its list wants it for other machines only
 */
export const ItemState = Schema.Literals([
  "listed",
  "missing",
  "unlisted",
  "ignored",
  "included",
  "elsewhere",
  "away",
]);
/** Whether it is on a list, but not for this machine. */
export const isForOthers = (state: ItemState) =>
  state === "elsewhere" || state === "away";
export type ItemState = typeof ItemState.Type;

/** What a machine is used for, such as "work". */
export const Profile = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z][a-z0-9-]*$/u))
);

/** `Work` for `work`. */
export const profileTitle = (profile: string) =>
  `${profile.slice(0, 1).toUpperCase()}${profile.slice(1)}`;

/** Whether `hangar assign` can say which profile it is for. The others need a file such as agents.work.toml. */
export const canHaveProfile = (kind: Kind) => kind === "app" || kind === "tool";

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
  /** The line that puts it on its list, or why Hangar can't write one. */
  keep: Schema.Union([ListLine, Schema.String]),
  kind: Kind,
  name: Schema.String,
  /** Where it comes from, its version, or why it is ignored. */
  note: Schema.String,
  /** Which machines want it, such as "Mac only". Empty when all of them do. */
  only: Schema.String,
  /** What it belongs with: a repo, a plugin, or a heading of the Brewfile. */
  origin: Schema.String,
  /** The only profile that wants it, or null for every machine. */
  profile: Schema.NullOr(Schema.String),
  /** What removing it means, or null when something else is in charge of it. */
  remove: Schema.NullOr(Schema.Literals(["uninstall", "unlist"])),
  state: ItemState,
  /** The name people know it by, such as "Visual Studio Code". */
  title: Schema.String,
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
  /** The heading it stands under in config.toml. */
  origin: Schema.String,
  /** When a file last changed. Null for a folder, or when it is not here. */
  changedAt: Schema.NullOr(Schema.Finite),
  /** Which machines have it, such as "Mac only". Empty when this one does. */
  only: Schema.String,
  path: Schema.String,
  type: Schema.Literals(["file", "folder", "absent"]),
});
export type TrackedFile = typeof TrackedFile.Type;

/** An app Homebrew did not install. */
export const OtherApp = Schema.Struct({
  /** The same app in Homebrew, when there is one. */
  cask: Schema.NullOr(
    Schema.Struct({
      about: Schema.String,
      /** What happens to the app itself, or empty when it stays as it is. */
      change: Schema.String,
      homepage: Schema.String,
      /** Why Homebrew can't take the app over as it is now. */
      hurdle: Schema.NullOr(Schema.String),
      name: Schema.String,
      /** Only root may do it, so it asks for a password. */
      needsTerminal: Schema.Boolean,
      way: Schema.Literals(["adopt", "replace", "install"]),
    })
  ),
  isFromStore: Schema.Boolean,
  name: Schema.String,
});
export type OtherApp = typeof OtherApp.Type;

export const Overview = Schema.Struct({
  files: Schema.Array(TrackedFile),
  host: Schema.String,
  otherApps: Schema.Array(OtherApp),
  profiles: Schema.Struct({
    /** Every profile there is to choose from. */
    all: Schema.Array(Schema.String),
    /** Those of this machine. */
    here: Schema.Array(Schema.String),
  }),
  sections: Schema.Array(Section),
});
export type Overview = typeof Overview.Type;

export const ItemKey = Schema.Struct({ kind: Kind, name: Schema.String });
export type ItemKey = typeof ItemKey.Type;

/** Tells items apart, also when an app and a skill share a name. */
export const itemId = ({ kind, name }: ItemKey) => `${kind} ${name}`;

/** Work that takes a while and can fail halfway. */
export const Task = Schema.TaggedUnion({
  /** Installs what is on the lists and not here. */
  Install: {},
  /** Lets Homebrew take over apps that were downloaded by hand. */
  Move: { apps: Schema.Array(Schema.String) },
  /** Uninstalls things and takes them off their lists. */
  Remove: { items: Schema.Array(ItemKey) },
});
export type Task = typeof Task.Type;

/** What happens during a task. */
export const TaskEvent = Schema.TaggedUnion({
  Failed: { command: Schema.String },
  Finished: { failed: Schema.Array(Schema.String) },
  Output: { line: Schema.String },
  Started: { command: Schema.String },
});
export type TaskEvent = typeof TaskEvent.Type;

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
  /** True when it is in shares.toml, so `hangar apply` brings it back. */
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
  /** True when devices on the same Wi-Fi reach it too, not only Tailscale. */
  isOnLan: Schema.Boolean,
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

/** What the page can show the text of. The path is inside a folder, or empty. */
export const Readable = Schema.Struct({
  name: Schema.String,
  path: Schema.String,
  type: Schema.Literals(["file", "mcp", "plugin", "skill"]),
});
export type Readable = typeof Readable.Type;

export const Contents = Schema.Struct({
  /** Every file in the folder. Empty for a single file. */
  files: Schema.Array(Schema.String),
  /** Where the file is, to open it elsewhere. */
  location: Schema.String,
  /** The file this is the text of. */
  path: Schema.String,
  /** Null when it is no text, or too long to show. */
  text: Schema.NullOr(Schema.String),
});
export type Contents = typeof Contents.Type;
