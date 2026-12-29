import {
  Clock,
  Console,
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Schema,
} from "effect";

import { Protocol, daysUntil } from "../../shared/domain.ts";
import type {
  LocalPort,
  NetworkOverview,
  Peer,
  Share,
} from "../../shared/domain.ts";
import { DotError } from "../../shared/rpc.ts";
import { Lists } from "../lists/lists.ts";
import { shareLine } from "../lists/toml.ts";
import { Machine } from "../system/machine.ts";
import { Shell } from "../system/shell.ts";
import { Unreadable } from "../system/unreadable.ts";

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

const OptionalList = Schema.optionalKey(
  Schema.NullOr(Schema.Array(Schema.String))
);
const Prefs = Schema.Struct({
  AdvertiseRoutes: OptionalList,
  AdvertiseTags: OptionalList,
  AppConnector: Schema.optionalKey(
    Schema.Struct({ Advertise: Schema.optionalKey(Schema.Boolean) })
  ),
  ControlURL: Schema.optionalKey(Schema.String),
  CorpDNS: Schema.optionalKey(Schema.Boolean),
  ExitNodeAllowLANAccess: Schema.optionalKey(Schema.Boolean),
  ExitNodeID: Schema.optionalKey(Schema.String),
  Hostname: Schema.optionalKey(Schema.String),
  OperatorUser: Schema.optionalKey(Schema.NullOr(Schema.String)),
  RouteAll: Schema.optionalKey(Schema.Boolean),
  RunSSH: Schema.optionalKey(Schema.Boolean),
  ShieldsUp: Schema.optionalKey(Schema.Boolean),
});

const wholeInternet = new Set(["0.0.0.0/0", "::/0"]);

const on = (flag: string, isOn: boolean | undefined) =>
  isOn === true ? [flag] : [];
const value = (flag: string, text: string | null | undefined) =>
  text === undefined || text === null || text === "" ? [] : [`${flag}=${text}`];

const lanAccess = "--exit-node-allow-lan-access";

/**
 * Tailscale demands this flag when the setting is on, and refuses it without an
 * exit node. So the setting has to be off while `tailscale up` runs.
 */
const needsExitNode = (prefs: typeof Prefs.Type) =>
  prefs.ExitNodeAllowLANAccess === true && (prefs.ExitNodeID ?? "") === "";

/**
 * The settings of this machine as flags. `tailscale up` refuses to run with any
 * flag unless all settings that differ from the default are named too.
 */
export const settingFlags = (prefs: typeof Prefs.Type): readonly string[] => {
  const routes = prefs.AdvertiseRoutes ?? [];
  const ownRoutes = routes.filter((route) => !wholeInternet.has(route));
  const server = prefs.ControlURL ?? "";
  return [
    ...on("--accept-routes", prefs.RouteAll),
    ...on("--accept-dns=false", prefs.CorpDNS === false),
    ...value("--exit-node", prefs.ExitNodeID),
    ...on(
      lanAccess,
      needsExitNode(prefs) ? false : prefs.ExitNodeAllowLANAccess
    ),
    ...on("--ssh", prefs.RunSSH),
    ...on("--shields-up", prefs.ShieldsUp),
    ...on("--advertise-connector", prefs.AppConnector?.Advertise),
    ...on("--advertise-exit-node", ownRoutes.length < routes.length),
    ...value("--advertise-routes", ownRoutes.join(",")),
    ...value("--advertise-tags", prefs.AdvertiseTags?.join(",")),
    ...value("--hostname", prefs.Hostname),
    ...value("--operator", prefs.OperatorUser),
    ...value("--login-server", server.endsWith(".tailscale.com") ? "" : server),
  ];
};

/** Something that listens: one program on one port. */
export interface Listener {
  readonly addresses: readonly string[];
  readonly pid: number;
  readonly port: number;
}

interface Served {
  readonly port: number;
  readonly protocol: Protocol;
  /** The local port behind it. */
  readonly target: number;
}

const KeyCheck = Schema.fromJsonString(
  Schema.Struct({
    checkedAt: Schema.Finite,
    expiry: Schema.NullOr(Schema.Finite),
  })
);
const halfDay = 43_200_000;
const keyFile = "~/.cache/dot/key-expiry.json";

const isProtocol = Schema.is(Protocol);
const machineName = (node: Node) => node.DNSName.split(".")[0] ?? node.DNSName;

const time = (text: string | undefined) => {
  const at = Date.parse(text ?? "");
  // Tailscale writes the year 1 for "never".
  return at > 0 ? at : null;
};

const toPeer =
  (isSelf: boolean) =>
  (node: Node): Peer => ({
    isSelf,
    keyExpiry: time(node.KeyExpiry),
    lastSeen: node.Online ? null : time(node.LastSeen),
    name: machineName(node),
    online: node.Online,
    os: node.OS,
  });

/** `127.0.0.1:80`, `*:80` or `[::1]:80`, without the zone Linux adds. */
const splitAddress = (address: string) => {
  const at = address.lastIndexOf(":");
  return {
    host: address.slice(0, at).replaceAll(/[[\]]/gu, "").replace(/%.*$/u, ""),
    port: Number(address.slice(at + 1)),
  };
};

const collect = (
  found: Iterable<{ readonly address: string; readonly pid: number }>
): readonly Listener[] => {
  const byPort = Map.groupBy(
    [...found].map(({ address, pid }) => ({ pid, ...splitAddress(address) })),
    ({ pid, port }) => `${pid} ${port}`
  );
  return [...byPort.values()].flatMap(([first, ...rest]) =>
    first
      ? [
          {
            addresses: [first, ...rest].map(({ host }) => host),
            pid: first.pid,
            port: first.port,
          },
        ]
      : []
  );
};

/** Reads `lsof -Fpn`: a line `p<pid>`, then lines `n<name>` that belong to it. */
const lsofNames = (output: string) => {
  let pid = 0;
  const found: { name: string; pid: number }[] = [];
  for (const line of output.split("\n")) {
    if (line.startsWith("p")) {
      pid = Number(line.slice(1));
    } else if (line.startsWith("n")) {
      found.push({ name: line.slice(1), pid });
    }
  }
  return found;
};

export const parseLsof = (output: string) =>
  collect(lsofNames(output).map(({ name, pid }) => ({ address: name, pid })));

/** Reads `ss -Htlnp`. Programs of other users have no process there. */
export const parseSs = (output: string) =>
  collect(
    output.split("\n").flatMap((line) => {
      const address = line.trim().split(/\s+/u).at(3);
      const pid = Number(/pid=(?<pid>\d+)/u.exec(line)?.groups?.pid ?? 0);
      return address === undefined || pid === 0 ? [] : [{ address, pid }];
    })
  );

const everywhere = new Set(["*", "0.0.0.0", "::"]);
const isLoopback = (host: string) =>
  host.startsWith("127.") || host === "::1" || host === "localhost";
/** Parts of the system itself, such as AirPlay, which nobody shares. */
const systemFolders = /^\/(?:System|Library\/Apple|usr\/libexec|usr\/sbin)\//u;

const served = (status: typeof ServeStatus.Type): readonly Served[] =>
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

/** HTTPS certificates are only valid for the full name. */
const address = (
  name: string,
  tailnet: string,
  { port, protocol }: Pick<Share, "port" | "protocol">
) => {
  const host = protocol === "https" ? `${name}.${tailnet}` : name;
  const isDefault = port === (protocol === "https" ? 443 : 80);
  return `${protocol}://${host}${isDefault ? "" : `:${port}`}`;
};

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
    readonly renew: Effect.Effect<void, DotError | Unreadable>;
    /** Shares a local port and answers with its address. */
    readonly share: (
      port: number,
      protocol: Protocol
    ) => Effect.Effect<string, DotError | Unreadable>;
    readonly stopSharing: (
      port: number
    ) => Effect.Effect<void, DotError | Unreadable>;
    /** Ports this machine should share, but does not. */
    readonly missing: Effect.Effect<
      readonly Pick<Share, "port" | "protocol">[],
      Unreadable
    >;
  }
>()("dot/cli/Network") {
  static readonly layer = Layer.effect(
    Network,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const lists = yield* Lists;
      const machine = yield* Machine;
      const shell = yield* Shell;

      const json = <S extends Schema.Constraint>(
        schema: S,
        ...args: string[]
      ) =>
        shell.read("tailscale", ...args).pipe(
          Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(schema))),
          Effect.catchTag("SchemaError", (error) =>
            Effect.fail(
              new Unreadable({
                message: `tailscale ${args.join(" ")}: ${error.message}`,
              })
            )
          )
        );

      const connection = Effect.gen(function* () {
        const status = yield* json(Status, "status", "--json");
        if (!status.Self || status.BackendState !== "Running") {
          return yield* new Unreadable({
            message:
              status.BackendState === "NeedsLogin"
                ? "This machine is signed out of Tailscale"
                : "Tailscale is off on this machine",
          });
        }
        const [, tailnet = ""] =
          /^[^.]+\.(?<tailnet>.+?)\.?$/u.exec(status.Self.DNSName) ?? [];
        return { self: status.Self, status, tailnet };
      });

      const serveStatus = json(ServeStatus, "serve", "status", "--json").pipe(
        Effect.map(served)
      );

      const listeners = (
        machine.isMac
          ? shell
              .read("lsof", "-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn")
              .pipe(Effect.map(parseLsof))
          : shell.read("ss", "-Htlnp").pipe(Effect.map(parseSs))
      ).pipe(Effect.orElseSucceed((): readonly Listener[] => []));

      /** The path of a program, and the folder it was started in. */
      const processes = Effect.fnUntraced(function* (pids: readonly number[]) {
        const list = [...new Set(pids)].join(",");
        const commands = yield* shell
          .read("ps", "-o", "pid=,comm=", "-p", list)
          .pipe(Effect.orElseSucceed(() => ""));
        const paths = new Map(
          commands.split("\n").flatMap((line) => {
            const parts = /^\s*(?<pid>\d+)\s+(?<path>.+)$/u.exec(line)?.groups;
            return parts
              ? [[Number(parts.pid), parts.path ?? ""] as const]
              : [];
          })
        );
        const folders = new Map<number, string>();
        if (machine.isMac) {
          const output = yield* shell
            .read("lsof", "-a", "-p", list, "-d", "cwd", "-Fpn")
            .pipe(Effect.orElseSucceed(() => ""));
          for (const { name, pid } of lsofNames(output)) {
            folders.set(pid, name);
          }
        } else {
          for (const pid of paths.keys()) {
            const folder = yield* fs
              .readLink(`/proc/${pid}/cwd`)
              .pipe(Effect.orElseSucceed(() => ""));
            folders.set(pid, folder);
          }
        }
        return { folders, paths };
      });

      const isAppPath = (path: string) =>
        path.includes(".app/") ||
        path.startsWith("/Library/") ||
        (path.startsWith(`${machine.home}/Library/`) &&
          !path.startsWith(`${machine.home}/Library/pnpm/`));

      /** `facet (node)` for a dev server, `T3 Code` for an app. */
      const describeProgram = (path: string, folder: string) => {
        const app = /\/(?<name>[^/]+)\.app\//u.exec(path)?.groups?.name;
        if (app !== undefined) {
          return app;
        }
        const program = path.slice(path.lastIndexOf("/") + 1);
        const project = folder.slice(folder.lastIndexOf("/") + 1);
        return project === "" || folder === machine.home
          ? program
          : `${project} (${program})`;
      };

      const localPorts = Effect.fnUntraced(function* (
        self: Node,
        tailnet: string
      ) {
        const found = (yield* listeners).filter(
          ({ pid }) => pid !== process.pid
        );
        if (found.length === 0) {
          return [];
        }
        const { folders, paths } = yield* processes(
          found.map(({ pid }) => pid)
        );
        const own = new Set(self.TailscaleIPs);
        const programs = found.filter(
          ({ pid }) => !systemFolders.test(paths.get(pid) ?? "")
        );
        const ports = programs.map(({ addresses, pid, port }): LocalPort => {
          const path = paths.get(pid) ?? "";
          const isReachable = addresses.some(
            (host) => everywhere.has(host) || own.has(host)
          );
          return {
            isApp: isAppPath(path),
            isOnLan: addresses.some(
              (host) =>
                everywhere.has(host) || !(own.has(host) || isLoopback(host))
            ),
            port,
            program: describeProgram(path, folders.get(pid) ?? ""),
            url: isReachable
              ? address(machineName(self), tailnet, { port, protocol: "http" })
              : null,
          };
        });
        // Several processes of one program can share a port.
        return [
          ...new Map(ports.map((entry) => [entry.port, entry])).values(),
        ].toSorted((a, b) => a.port - b.port);
      });

      const overview = Effect.gen(function* () {
        const { self, status, tailnet } = yield* connection;
        const name = machineName(self);
        const [all, active, ports] = yield* Effect.all(
          [lists.shares, serveStatus, localPorts(self, tailnet)],
          { concurrency: "unbounded" }
        );
        const programs = new Map(
          ports.map((entry) => [entry.port, entry.program])
        );
        const wanted = wantedBy(all, name);
        const isActive = new Set(active.map(({ port }) => port));
        const here = [
          ...active.map((entry) => ({ ...entry, active: true })),
          ...wanted
            .filter(({ port }) => !isActive.has(port))
            .map((entry) => ({ ...entry, active: false, target: entry.port })),
        ].map((entry): Share => ({
          active: entry.active,
          machine: name,
          onList: wanted.some(({ port }) => port === entry.port),
          port: entry.port,
          program: programs.get(entry.target) ?? "",
          protocol: entry.protocol,
          url: address(name, tailnet, entry),
        }));
        const elsewhere = Object.keys(all)
          .filter((other) => other !== name)
          .flatMap((other) =>
            wantedBy(all, other).map((entry): Share => ({
              ...entry,
              active: true,
              machine: other,
              onList: true,
              program: "",
              url: address(other, tailnet, entry),
            }))
          );
        const peers = Object.values(status.Peer ?? {})
          .map(toPeer(false))
          .toSorted(
            (a, b) =>
              Number(b.online) - Number(a.online) ||
              (b.lastSeen ?? 0) - (a.lastSeen ?? 0) ||
              a.name.localeCompare(b.name, "en")
          );
        return {
          error: null,
          machines: [toPeer(true)(self), ...peers],
          name,
          ports,
          shares: [...here, ...elsewhere],
          warnings: status.Health ?? [],
        } satisfies NetworkOverview;
      });

      /** Every new terminal asks for this, and asking Tailscale takes half a second. */
      const keyExpiry = Effect.gen(function* () {
        const file = machine.at(keyFile);
        const now = yield* Clock.currentTimeMillis;
        const known = yield* fs
          .readFileString(file)
          .pipe(Effect.flatMap(Schema.decodeEffect(KeyCheck)), Effect.option);
        if (Option.isSome(known) && now - known.value.checkedAt < halfDay) {
          return known.value.expiry;
        }
        const expiry = time((yield* connection).self.KeyExpiry);
        const content = JSON.stringify({ checkedAt: now, expiry });
        yield* fs
          .makeDirectory(machine.at("~/.cache/dot"), { recursive: true })
          .pipe(
            Effect.andThen(fs.writeFileString(file, content)),
            Effect.ignore
          );
        return expiry;
      });

      const expiring = Effect.gen(function* () {
        const expiry = yield* keyExpiry;
        const days = daysUntil(expiry, yield* Clock.currentTimeMillis);
        return days > 14
          ? []
          : [
              `this machine drops off Tailscale in ${days} days; run \`dot renew\``,
            ];
      }).pipe(Effect.orElseSucceed((): readonly string[] => []));

      const renew = Effect.gen(function* () {
        if (process.env.SSH_CONNECTION !== undefined) {
          return yield* new DotError({
            message:
              "renewing cuts the connection, and with it this SSH session. Run it on the machine itself, or turn off key expiry at https://login.tailscale.com/admin/machines",
          });
        }
        const prefs = yield* json(Prefs, "debug", "prefs");
        const mayChange =
          machine.isMac ||
          "tailscale" in machine.standIns ||
          process.getuid?.() === 0 ||
          (prefs.OperatorUser ?? "") !== "";
        const run = (...args: readonly string[]) => {
          const [program = "", ...rest] = [
            ...(mayChange ? [] : ["sudo"]),
            "tailscale",
            ...args,
          ];
          return Console.log(`$ ${[program, ...rest].join(" ")}`).pipe(
            Effect.andThen(shell.attached(program, ...rest))
          );
        };
        const signIn = run("up", "--force-reauth", ...settingFlags(prefs));
        const worked = yield* needsExitNode(prefs)
          ? Effect.acquireUseRelease(
              run("set", `${lanAccess}=false`),
              () => signIn,
              () => run("set", `${lanAccess}=true`)
            )
          : signIn;
        // The next terminal should not warn about the old key.
        yield* fs
          .remove(machine.at(keyFile), { force: true })
          .pipe(Effect.ignore);
        if (!worked) {
          return yield* new DotError({ message: "the key was not renewed" });
        }
      });

      const missing = Effect.gen(function* () {
        const all = yield* lists.shares;
        if (Object.keys(all).length === 0) {
          return [];
        }
        const { self } = yield* connection;
        const active = new Set((yield* serveStatus).map(({ port }) => port));
        return wantedBy(all, machineName(self)).filter(
          ({ port }) => !active.has(port)
        );
      });

      const share = Effect.fn("Network.share")(function* (
        port: number,
        protocol: Protocol
      ) {
        const { self, tailnet } = yield* connection;
        const name = machineName(self);
        const url = address(name, tailnet, { port, protocol });
        const current = (yield* serveStatus).find(
          (entry) => entry.port === port
        );
        if (
          current &&
          (current.target !== port || current.protocol !== protocol)
        ) {
          return yield* new DotError({
            message: `Port ${port} is already shared as ${address(name, tailnet, current)}, which opens port ${current.target}.`,
          });
        }
        const open = (yield* localPorts(self, tailnet)).find(
          (entry) => entry.port === port && entry.url !== null
        );
        if (!current && open) {
          return yield* new DotError({
            message: `${open.program} already listens for other machines. Open ${open.url ?? url}.`,
          });
        }
        if (!current) {
          yield* shell.read(
            "tailscale",
            "serve",
            "--yes",
            "--bg",
            `--${protocol}=${port}`,
            String(port)
          );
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
        const { self } = yield* connection;
        const name = machineName(self);
        const current = (yield* serveStatus).find(
          (entry) => entry.port === port
        );
        const onList = (yield* lists.shares)[name]?.[port];
        if (!isProtocol(onList)) {
          return yield* new DotError({
            message: current
              ? `Port ${port} was not shared by dot. If nothing needs it, run: tailscale serve --${current.protocol}=${port} off`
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
        renew,
        expiring,
        missing,
        overview,
        share,
        stopSharing,
      });
    })
  );
}
