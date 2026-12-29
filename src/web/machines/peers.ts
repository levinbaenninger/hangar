import { daysUntil } from "../../shared/domain.ts";
import type { Peer } from "../../shared/domain.ts";

/** Whether its key runs out within a month, which takes it off Tailscale. */
export const expiresSoon = ({ keyExpiry }: Peer, now: number) =>
  daysUntil(keyExpiry, now) <= 30;
