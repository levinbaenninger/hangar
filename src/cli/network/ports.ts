import { Effect, FileSystem } from "effect";

import { Machine } from "../system/machine.ts";
import { Shell } from "../system/shell.ts";

/** `127.0.0.1:80`, `*:80` or `[::1]:80`, without the zone Linux adds. */
export const splitAddress = (address: string) => {
  const at = address.lastIndexOf(":");
  return {
    host: address.slice(0, at).replaceAll(/[[\]]/gu, "").replace(/%.*$/u, ""),
    port: Number(address.slice(at + 1)),
  };
};

/** Something that listens: one program on one port. */
export interface Listener {
  readonly addresses: readonly string[];
  readonly pid: number;
  readonly port: number;
}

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

const parseLsof = (output: string) =>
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

/** Parts of the system itself, such as AirPlay, which nobody shares. */
const systemFolders = /^\/(?:System|Library\/Apple|usr\/libexec|usr\/sbin)\//u;

/** Finds the programs that listen on this machine. */
export const makeListeners = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const machine = yield* Machine;
  const shell = yield* Shell;

  const found = (
    machine.isMac
      ? shell
          .read("lsof", "-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn")
          .pipe(Effect.map(parseLsof))
      : shell.read("ss", "-Htlnp").pipe(Effect.map(parseSs))
  ).pipe(Effect.orElseSucceed((): readonly Listener[] => []));

  /** Process -> the path of its program. */
  const pathsOf = (pids: string) =>
    shell.read("ps", "-o", "pid=,comm=", "-p", pids).pipe(
      Effect.orElseSucceed(() => ""),
      Effect.map(
        (output) =>
          new Map(
            output.split("\n").flatMap((line) => {
              const parts = /^\s*(?<pid>\d+)\s+(?<path>.+)$/u.exec(
                line
              )?.groups;
              return parts
                ? [[Number(parts.pid), parts.path ?? ""] as const]
                : [];
            })
          )
      )
    );

  /** Process -> the folder it was started in. */
  const foldersOf = (pids: string, all: Iterable<number>) =>
    machine.isMac
      ? shell.read("lsof", "-a", "-p", pids, "-d", "cwd", "-Fpn").pipe(
          Effect.orElseSucceed(() => ""),
          Effect.map(
            (output) =>
              new Map(lsofNames(output).map(({ name, pid }) => [pid, name]))
          )
        )
      : Effect.forEach(all, (pid) =>
          fs.readLink(`/proc/${pid}/cwd`).pipe(
            Effect.orElseSucceed(() => ""),
            Effect.map((folder) => [pid, folder] as const)
          )
        ).pipe(Effect.map((folders) => new Map(folders)));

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

  /** Each with its program, but without dot itself and parts of the system. */
  const listeners = Effect.gen(function* () {
    const others = (yield* found).filter(({ pid }) => pid !== process.pid);
    if (others.length === 0) {
      return [];
    }
    const pids = [...new Set(others.map(({ pid }) => pid))].join(",");
    const paths = yield* pathsOf(pids);
    const folders = yield* foldersOf(pids, paths.keys());
    return others.flatMap(({ addresses, pid, port }) => {
      const path = paths.get(pid) ?? "";
      return systemFolders.test(path)
        ? []
        : [
            {
              addresses,
              isApp: isAppPath(path),
              port,
              program: describeProgram(path, folders.get(pid) ?? ""),
            },
          ];
    });
  });

  return { listeners };
});
