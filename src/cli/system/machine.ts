import { hostname, platform } from "node:os";

import { Config, Context, Effect, FileSystem, Layer, Path } from "effect";

const candidateBins = [
  "~/.vite-plus/bin",
  "~/.local/bin",
  "/opt/homebrew/bin",
  "/usr/local/bin",
  "/home/linuxbrew/.linuxbrew/bin",
  "~/.vite-plus/fallback-bin",
];

/** In WSL, Tailscale runs in Windows, which shares the ports of WSL too. */
const windowsPrograms = {
  tailscale: "/mnt/c/Program Files/Tailscale/tailscale.exe",
};

/**
 * WSL starts Windows programs through a socket. The one a terminal hands down
 * stops working some time after that terminal closes, but dot's server lives on.
 * This one belongs to WSL itself.
 */
const wslSocket = "/run/WSL/1_interop";

/** Where things are on this machine. */
export class Machine extends Context.Service<
  Machine,
  {
    readonly home: string;
    readonly isMac: boolean;
    /** Where apps are: `shared` is where Homebrew puts them. Empty without Mac apps. */
    readonly appFolders: { readonly own: string; readonly shared: string };
    readonly host: string;
    /**
     * The bundle ID of the app dot was started from, such as a terminal. macOS
     * gives dot the permissions of that app. Empty when nothing says.
     */
    readonly startedBy: string;
    /** Folders to search for programs, also when dot starts without a login shell. */
    readonly bins: readonly string[];
    /** The socket that starts Windows programs from WSL. Empty elsewhere. */
    readonly interop: string;
    /** Programs that are only in Windows, seen from WSL: name -> path. */
    readonly standIns: Readonly<Record<string, string>>;
    /** An absolute path from one that may start with `~/`. */
    readonly at: (path: string) => string;
  }
>()("dot/cli/Machine") {
  static readonly layer = Layer.effect(
    Machine,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* Config.String("HOME");
      const inherited = yield* Config.String("PATH").pipe(
        Config.withDefault("/usr/bin:/bin")
      );
      const at = (file: string) =>
        file.startsWith("~/") ? path.join(home, file.slice(2)) : file;
      const present = yield* Effect.filter(candidateBins.map(at), (bin) =>
        fs.exists(bin).pipe(Effect.orElseSucceed(() => false))
      );
      const bins = [...new Set([...present, ...inherited.split(":")])];
      const exists = (file: string) =>
        fs.exists(file).pipe(Effect.orElseSucceed(() => false));
      const standIns = yield* Effect.filter(
        Object.entries(windowsPrograms),
        Effect.fnUntraced(function* ([name, file]) {
          const own = yield* Effect.filter(bins, (bin) =>
            exists(path.join(bin, name))
          );
          return own.length === 0 && (yield* exists(file));
        })
      );
      return Machine.of({
        appFolders: { own: at("~/Applications"), shared: "/Applications" },
        at,
        bins,
        home,
        host: hostname().split(".")[0] ?? "This machine",
        interop: (yield* exists(wslSocket)) ? wslSocket : "",
        isMac: platform() === "darwin",
        standIns: Object.fromEntries(standIns),
        startedBy: yield* Config.String("__CFBundleIdentifier").pipe(
          Config.withDefault("")
        ),
      });
    })
  );
}
