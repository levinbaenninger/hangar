import type { Item, Overview, Peer } from "../../src/shared/domain.ts";

export const item = (
  known: Pick<Item, "kind" | "name"> & Partial<Item>
): Item => ({
  about: "",
  homepage: null,
  keep: "",
  note: "",
  only: "",
  origin: "",
  profile: null,
  remove: null,
  state: "unlisted",
  title: known.name,
  ...known,
});

export const overview = (items: readonly Item[]): Overview => ({
  files: [],
  host: "mac",
  otherApps: [],
  profiles: { all: [], here: [] },
  sections: [{ error: null, items, kind: "tool" }],
});

export const peer = (known: Partial<Peer>): Peer => ({
  isSelf: false,
  keyExpiry: null,
  lastSeen: null,
  name: "server",
  online: true,
  os: "linux",
  ...known,
});
