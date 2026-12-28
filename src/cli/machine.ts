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
      return Machine.of({
        appFolders: { own: at("~/Applications"), shared: "/Applications" },
        at,
        bins: [...new Set([...present, ...inherited.split(":")])],
        home,
        host: hostname().split(".")[0] ?? "This machine",
        isMac: platform() === "darwin",
        startedBy: yield* Config.String("__CFBundleIdentifier").pipe(
          Config.withDefault("")
        ),
      });
    })
  );
}
