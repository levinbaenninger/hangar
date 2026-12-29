import { Context, Effect, Layer, Path } from "effect";

import { NotAllowed } from "../../shared/rpc.ts";
import { Machine } from "../system/machine.ts";
import { Shell } from "../system/shell.ts";
import type { Unreadable } from "../system/unreadable.ts";

/**
 * macOS lets an app change other apps only when it has the permission "App
 * Management". What counts is the app Hangar was started from, not Hangar itself.
 */
export class Permission extends Context.Service<
  Permission,
  {
    /** Fails when macOS would stop Homebrew halfway through these apps. */
    readonly toChange: (
      apps: readonly string[]
    ) => Effect.Effect<void, NotAllowed>;
    readonly openSettings: Effect.Effect<void, Unreadable>;
  }
>()("hangar/cli/Permission") {
  static readonly layer = Layer.effect(
    Permission,
    Effect.gen(function* () {
      const machine = yield* Machine;
      const path = yield* Path.Path;
      const shell = yield* Shell;

      /** Only trying tells, and Homebrew itself tries the same way. */
      const isDenied = Effect.fnUntraced(function* (app: string) {
        const file = path.join(app, ".homebrew-write-test");
        const why = yield* shell.read("touch", file).pipe(
          Effect.as(""),
          Effect.catch((error) => Effect.succeed(error.message))
        );
        if (why === "") {
          yield* shell.read("rm", "-f", file).pipe(Effect.ignore);
        }
        // An app of root says "Permission denied" instead, and sudo helps there.
        return why.includes("Operation not permitted");
      });

      const starter = Effect.gen(function* () {
        const id = machine.startedBy;
        if (!/^[\w.-]+$/u.test(id)) {
          return "";
        }
        const found = yield* shell
          .read("mdfind", `kMDItemCFBundleIdentifier == "${id}"`)
          .pipe(Effect.orElseSucceed(() => ""));
        const [app = ""] = found.split("\n");
        return path.basename(app, ".app");
      });

      const toChange = Effect.fn("Permission.toChange")(function* (
        apps: readonly string[]
      ) {
        for (const app of apps) {
          if (yield* isDenied(app)) {
            const name = yield* starter;
            const who = name || "the app you started this from";
            return yield* new NotAllowed({
              app: name,
              message: `macOS does not let ${who} change ${path.basename(app, ".app")}. Turn on ${name || "it"} in System Settings, Privacy & Security, App Management. Then try again.`,
            });
          }
        }
      });

      return Permission.of({
        openSettings: shell
          .read(
            "open",
            "x-apple.systempreferences:com.apple.preference.security?Privacy_AppBundles"
          )
          .pipe(Effect.asVoid),
        toChange,
      });
    })
  );
}
