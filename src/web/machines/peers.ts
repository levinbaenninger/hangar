import { daysUntil } from "../../shared/domain.ts";
import type { Peer } from "../../shared/domain.ts";
import { dayAndMonth } from "../format.ts";

const ago = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

const osNames: Record<string, string> = {
  linux: "Linux",
  windows: "Windows",
};

/** Whether its key runs out within a month, which takes it off Tailscale. */
export const expiresSoon = ({ keyExpiry }: Peer, now: number) =>
  daysUntil(keyExpiry, now) <= 30;

const lastSeen = (at: number | null, now: number) => {
  if (at === null) {
    return "Offline";
  }
  const hours = Math.round((at - now) / 3_600_000);
  return hours > -24
    ? ago.format(Math.min(hours, -1), "hour")
    : ago.format(Math.round(hours / 24), "day");
};

/** What matters most about it: its key, or else when it was there. */
export const peerStatus = (peer: Peer, now: number) => {
  if (expiresSoon(peer, now)) {
    return `Key expires ${dayAndMonth.format(peer.keyExpiry ?? 0)}`;
  }
  return peer.online ? "Online" : lastSeen(peer.lastSeen, now);
};

export const keyHint = ({ keyExpiry }: Peer) =>
  keyExpiry === null
    ? "The key never expires"
    : `The key expires ${dayAndMonth.format(keyExpiry)}`;

export const aboutPeer = ({ isSelf, name, os }: Peer) => {
  const system = osNames[os] ?? os;
  if (isSelf) {
    return `${system}, this one`;
  }
  // The Rex app signs in to Tailscale as a device of its own.
  return name.endsWith("-rex") ? `${system}, only for Rex` : system;
};
