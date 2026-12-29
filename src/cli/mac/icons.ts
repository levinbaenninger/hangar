import { Context, Effect, FileSystem, Layer, Option, Path } from "effect";

import { Inventory } from "../inventory.ts";
import { Machine } from "../system/machine.ts";
import { Shell, Unreadable } from "../system/shell.ts";

/** Twice the size the page shows them at. */
const pixels = 72;

/** Pictures of the installed Mac apps, kept in ~/.cache/dot/icons. */
export class Icons extends Context.Service<
  Icons,
  {
    /** Data URLs by item id. Apps without a readable icon are left out. */
    readonly all: Effect.Effect<Readonly<Record<string, string>>, Unreadable>;
  }
>()("dot/cli/Icons") {
  static readonly layer = Layer.effect(
    Icons,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const inventory = yield* Inventory;
      const machine = yield* Machine;
      const path = yield* Path.Path;
      const shell = yield* Shell;
      const cache = machine.at("~/.cache/dot/icons");

      const changedAt = (file: string) =>
        fs.stat(file).pipe(
          Effect.map((info) =>
            Option.match(info.mtime, {
              onNone: () => 0,
              onSome: (at) => at.getTime(),
            })
          )
        );

      const convert = Effect.fnUntraced(function* (app: string, png: string) {
        const plist = path.join(app, "Contents/Info.plist");
        const isFresh = yield* Effect.all([
          changedAt(png),
          changedAt(plist),
        ]).pipe(
          Effect.map(([made, updated]) => made > updated),
          Effect.orElseSucceed(() => false)
        );
        if (!isFresh) {
          const name = (yield* shell.read(
            "plutil",
            "-extract",
            "CFBundleIconFile",
            "raw",
            plist
          )).trim();
          const icns = name.endsWith(".icns") ? name : `${name}.icns`;
          yield* shell.read(
            "sips",
            "-s",
            "format",
            "png",
            "-Z",
            String(pixels),
            path.join(app, "Contents/Resources", icns),
            "--out",
            png
          );
        }
        const bytes = yield* fs.readFile(png);
        return `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
      });

      const all = Effect.gen(function* () {
        if (!machine.isMac) {
          return {};
        }
        yield* fs
          .makeDirectory(cache, { recursive: true })
          .pipe(
            Effect.mapError(
              (error) => new Unreadable({ message: error.message })
            )
          );
        const found = yield* Effect.forEach(
          Object.entries(yield* inventory.appPaths),
          ([id, app]) =>
            convert(
              app,
              path.join(cache, `${encodeURIComponent(id)}.png`)
            ).pipe(
              Effect.map((icon) => [[id, icon] as const]),
              Effect.orElseSucceed((): (readonly [string, string])[] => [])
            ),
          { concurrency: 8 }
        );
        return Object.fromEntries(found.flat());
      });

      return Icons.of({ all });
    })
  );
}
