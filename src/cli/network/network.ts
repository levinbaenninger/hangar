import { Context, Effect, Layer, Schema } from "effect";

import { Protocol } from "../../shared/domain.ts";
import type { LocalPort, NetworkOverview, Share } from "../../shared/domain.ts";
import { HangarError } from "../../shared/rpc.ts";
import { Lists } from "../lists/lists.ts";
import { shareLine } from "../lists/toml.ts";
import { Shell } from "../system/shell.ts";
import type { Unreadable } from "../system/unreadable.ts";
import { makeKey } from "./key.ts";
import { makeListeners } from "./ports.ts";
import { makeTailscale, serveCommand } from "./tailscale.ts";

const isProtocol = Schema.is(Protocol);
const everywhere = new Set(["*", "0.0.0.0", "::"]);
const isLoopback = (host: string) =>
  host.startsWith("127.") || host === "::1" || host === "localhost";

/** The ports that a machine should share, says shares.toml. */
const wantedBy = (
  all: Readonly<Record<string, Readonly<Record<string, Protocol>>>>,
  name: string
) =>
  Object.entries(all[name] ?? {}).map(([port, protocol]) => ({
    port: Number(port),
    protocol,
  }));

/** Tailscale: which machines there are, and which ports they can open here. */
export class Network extends Context.Service<
  Network,
  {
    readonly overview: Effect.Effect<NetworkOverview, Unreadable>;
    /** Why this machine will soon drop off Tailscale. Empty when it won't. */
    readonly expiring: Effect.Effect<readonly string[]>;
    /** Signs in again, so the key lasts for another while. Needs a terminal. */
    readonly renew: Effect.Effect<void, HangarError | Unreadable>;
    /** Shares a local port and answers with its address. */
    readonly share: (
      port: number,
      protocol: Protocol
    ) => Effect.Effect<string, HangarError | Unreadable>;
    readonly stopSharing: (
      port: number
    ) => Effect.Effect<void, HangarError | Unreadable>;
    /** Ports this machine should share, but does not. */
    readonly missing: Effect.Effect<
      readonly Pick<Share, "port" | "protocol">[],
      Unreadable
    >;
  }
>()("hangar/cli/Network") {
  static readonly layer = Layer.effect(
    Network,
    Effect.gen(function* () {
      const { expiring, renew } = yield* makeKey;
      const { listeners } = yield* makeListeners;
      const lists = yield* Lists;
      const shell = yield* Shell;
      const { connection, served } = yield* makeTailscale;

      const localPorts = Effect.fnUntraced(function* ({
        addresses: own,
        self,
        urlOf,
      }: Effect.Success<typeof connection>) {
        const ports = (yield* listeners).map(
          ({ addresses, isApp, port, program }): LocalPort => ({
            isApp,
            isOnLan: addresses.some(
              (host) =>
                everywhere.has(host) || !(own.has(host) || isLoopback(host))
            ),
            port,
            program,
            url: addresses.some((host) => everywhere.has(host) || own.has(host))
              ? urlOf(self.name, { port, protocol: "http" })
              : null,
          })
        );
        // Several processes of one program can share a port.
        return [
          ...new Map(ports.map((entry) => [entry.port, entry])).values(),
        ].toSorted((a, b) => a.port - b.port);
      });

      const overview = Effect.gen(function* () {
        const connected = yield* connection;
        const { health, peers, self, urlOf } = connected;
        const { name } = self;
        const [all, active, ports] = yield* Effect.all(
          [lists.shares, served, localPorts(connected)],
          { concurrency: "unbounded" }
        );
        const wanted = wantedBy(all, name);
        const isActive = new Set(active.map(({ port }) => port));
        const isWanted = new Set(wanted.map(({ port }) => port));
        const programs = new Map(
          ports.map(({ port, program }) => [port, program])
        );
        const toShare = (
          machine: string,
          { port, protocol }: Pick<Share, "port" | "protocol">
        ): Share => ({
          active: true,
          machine,
          onList: true,
          port,
          program: "",
          protocol,
          url: urlOf(machine, { port, protocol }),
        });
        const shares = [
          ...active.map((entry) => ({
            ...toShare(name, entry),
            onList: isWanted.has(entry.port),
            program: programs.get(entry.target) ?? "",
          })),
          ...wanted
            .filter(({ port }) => !isActive.has(port))
            .map((entry) => ({
              ...toShare(name, entry),
              active: false,
              program: programs.get(entry.port) ?? "",
            })),
          ...Object.keys(all)
            .filter((other) => other !== name)
            .flatMap((other) =>
              wantedBy(all, other).map((entry) => toShare(other, entry))
            ),
        ];
        const others = peers.toSorted(
          (a, b) =>
            Number(b.online) - Number(a.online) ||
            (b.lastSeen ?? 0) - (a.lastSeen ?? 0) ||
            a.name.localeCompare(b.name, "en")
        );
        return {
          error: null,
          machines: [self, ...others],
          name,
          ports,
          shares,
          warnings: health,
        } satisfies NetworkOverview;
      });

      const missing = Effect.gen(function* () {
        const all = yield* lists.shares;
        if (Object.keys(all).length === 0) {
          return [];
        }
        const { self } = yield* connection;
        const active = new Set((yield* served).map(({ port }) => port));
        return wantedBy(all, self.name).filter(({ port }) => !active.has(port));
      });

      const share = Effect.fn("Network.share")(function* (
        port: number,
        protocol: Protocol
      ) {
        const connected = yield* connection;
        const { name } = connected.self;
        const url = connected.urlOf(name, { port, protocol });
        const current = (yield* served).find((entry) => entry.port === port);
        if (
          current &&
          (current.target !== port || current.protocol !== protocol)
        ) {
          return yield* new HangarError({
            message: `Port ${port} is already shared as ${connected.urlOf(name, current)}, which opens port ${current.target}.`,
          });
        }
        const open = (yield* localPorts(connected)).find(
          (entry) => entry.port === port && entry.url !== null
        );
        if (!current && open) {
          return yield* new HangarError({
            message: `${open.program} already listens for other machines. Open ${open.url ?? url}.`,
          });
        }
        if (!current) {
          yield* shell.read(...serveCommand({ port, protocol }));
        }
        const onList = (yield* lists.shares)[name]?.[port];
        if (onList === undefined) {
          yield* lists.write(shareLine(name, port, protocol));
        }
        return url;
      });

      const stopSharing = Effect.fn("Network.stopSharing")(function* (
        port: number
      ) {
        const { name } = (yield* connection).self;
        const current = (yield* served).find((entry) => entry.port === port);
        const onList = (yield* lists.shares)[name]?.[port];
        if (!isProtocol(onList)) {
          return yield* new HangarError({
            message: current
              ? `Port ${port} was not shared by Hangar. If nothing needs it, run: tailscale serve --${current.protocol}=${port} off`
              : `Port ${port} is not shared.`,
          });
        }
        if (current) {
          yield* shell.read(
            "tailscale",
            "serve",
            `--${current.protocol}=${port}`,
            "off"
          );
        }
        yield* lists.undo(shareLine(name, port, onList));
      });

      return Network.of({
        expiring,
        missing,
        overview,
        renew,
        share,
        stopSharing,
      });
    })
  );
}
