import { Effect, Schema } from "effect";

import type { Peer, Protocol, Share } from "../../shared/domain.ts";
import { Shell, parseOutput } from "../system/shell.ts";
import type { Command } from "../system/shell.ts";
import { Unreadable } from "../system/unreadable.ts";
import { splitAddress } from "./ports.ts";
import { Prefs } from "./settings.ts";

const Node = Schema.Struct({
  DNSName: Schema.String,
  KeyExpiry: Schema.optionalKey(Schema.String),
  LastSeen: Schema.optionalKey(Schema.String),
  OS: Schema.String,
  Online: Schema.Boolean,
  TailscaleIPs: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.String))),
});
type Node = typeof Node.Type;

const Status = Schema.Struct({
  BackendState: Schema.String,
  Health: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.String))),
  Peer: Schema.optionalKey(Schema.NullOr(Schema.Record(Schema.String, Node))),
  Self: Schema.optionalKey(Schema.NullOr(Node)),
});

const ServeStatus = Schema.Struct({
  TCP: Schema.optionalKey(
    Schema.Record(
      Schema.String,
      Schema.Struct({
        HTTP: Schema.optionalKey(Schema.Boolean),
        HTTPS: Schema.optionalKey(Schema.Boolean),
      })
    )
  ),
  Web: Schema.optionalKey(
    Schema.Record(
      Schema.String,
      Schema.Struct({
        Handlers: Schema.optionalKey(
          Schema.Record(
            Schema.String,
            Schema.Struct({ Proxy: Schema.optionalKey(Schema.String) })
          )
        ),
      })
    )
  ),
});

/** A port that Tailscale opens for other machines right now. */
interface Served {
  readonly port: number;
  readonly protocol: Protocol;
  /** The local port behind it. */
  readonly target: number;
}

const servedIn = (status: typeof ServeStatus.Type): readonly Served[] =>
  Object.entries(status.Web ?? {}).flatMap(([host, { Handlers = {} }]) => {
    const { port } = splitAddress(host);
    const target = /:(?<port>\d+)\/?$/u.exec(Handlers["/"]?.Proxy ?? "")?.groups
      ?.port;
    return target === undefined
      ? []
      : [
          {
            port,
            protocol: status.TCP?.[port]?.HTTPS === true ? "https" : "http",
            target: Number(target),
          },
        ];
  });

const time = (text: string | undefined) => {
  const at = Date.parse(text ?? "");
  // Tailscale writes the year 1 for "never".
  return at > 0 ? at : null;
};

const toPeer = (node: Node, isSelf: boolean): Peer => ({
  isSelf,
  keyExpiry: time(node.KeyExpiry),
  lastSeen: node.Online ? null : time(node.LastSeen),
  name: node.DNSName.split(".")[0] ?? node.DNSName,
  online: node.Online,
  os: node.OS,
});

/** Opens a port for other machines, also after a restart. */
export const serveCommand = ({
  port,
  protocol,
}: Pick<Share, "port" | "protocol">): Command => [
  "tailscale",
  "serve",
  "--yes",
  "--bg",
  `--${protocol}=${port}`,
  String(port),
];

/** Asks Tailscale. */
export const makeTailscale = Effect.gen(function* () {
  const shell = yield* Shell;

  const json = <S extends Schema.Constraint>(schema: S, ...args: string[]) =>
    shell
      .read("tailscale", ...args)
      .pipe(Effect.flatMap(parseOutput(`tailscale ${args.join(" ")}`, schema)));

  /** The machines on it. Fails when this one is not connected. */
  const connection = Effect.gen(function* () {
    const { BackendState, Health, Peer, Self } = yield* json(
      Status,
      "status",
      "--json"
    );
    if (!Self || BackendState !== "Running") {
      return yield* new Unreadable({
        message:
          BackendState === "NeedsLogin"
            ? "This machine is signed out of Tailscale"
            : "Tailscale is off on this machine",
      });
    }
    const [, tailnet = ""] =
      /^[^.]+\.(?<tailnet>.+?)\.?$/u.exec(Self.DNSName) ?? [];
    return {
      addresses: new Set(Self.TailscaleIPs),
      health: Health ?? [],
      peers: Object.values(Peer ?? {}).map((node) => toPeer(node, false)),
      self: toPeer(Self, true),
      /** The address of a port, on this machine or another one. */
      urlOf: (
        name: string,
        { port, protocol }: Pick<Share, "port" | "protocol">
      ) => {
        // HTTPS certificates are only valid for the full name.
        const host = protocol === "https" ? `${name}.${tailnet}` : name;
        const isDefault = port === (protocol === "https" ? 443 : 80);
        return `${protocol}://${host}${isDefault ? "" : `:${port}`}`;
      },
    };
  });

  return {
    connection,
    prefs: json(Prefs, "debug", "prefs"),
    served: json(ServeStatus, "serve", "status", "--json").pipe(
      Effect.map(servedIn)
    ),
  };
});
