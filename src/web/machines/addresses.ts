import type { LocalPort, NetworkOverview, Share } from "../../shared/domain.ts";

/** An address other machines can open, and who made it one. */
export interface Address {
  readonly name: string;
  readonly url: string;
  readonly why: string;
  readonly isOff: boolean;
  /** The port, when Hangar shares it and can stop that. */
  readonly stops: number | null;
}

const shareAddress = (share: Share, self: string): Address => {
  const isHere = share.machine === self;
  const program = share.program || `Port ${share.port}`;
  const madeBy = "set up in Tailscale, not by Hangar";
  return {
    isOff: !share.active,
    name: isHere ? program : share.machine,
    stops: share.onList && isHere ? share.port : null,
    url: share.url,
    why: share.onList ? "on your list" : madeBy,
  };
};

const openAddress = (entry: LocalPort): Address => ({
  isOff: false,
  name: entry.program,
  stops: null,
  url: entry.url ?? "",
  why: entry.isOnLan
    ? "opened by the program itself, on your local network too"
    : "opened by the program itself",
});

/** The ports of this machine that Tailscale does not share. */
const unsharedPorts = ({ name, ports, shares }: NetworkOverview) => {
  const shared = new Set(
    shares.filter(({ machine }) => machine === name).map(({ port }) => port)
  );
  return ports.filter(({ port }) => !shared.has(port));
};

/** What other machines can open: shared ports, then programs that let them in. */
export const toAddresses = (network: NetworkOverview): readonly Address[] => [
  ...network.shares.map((share) => shareAddress(share, network.name)),
  ...unsharedPorts(network)
    // High ports are picked at random, so nobody opens them by hand.
    .filter(({ isApp, port, url }) => url !== null && (!isApp || port < 49_152))
    .map(openAddress),
];

/** What only this machine can open: ports of installed apps, or of the rest. */
export const localPorts = (network: NetworkOverview, isApp: boolean) =>
  unsharedPorts(network).filter(
    (entry) => entry.url === null && entry.isApp === isApp
  );
