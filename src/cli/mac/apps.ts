import { Context, Effect, FileSystem, Layer, Path } from "effect";

import type { OtherApp } from "../../shared/domain.ts";
import { appsOf, makeCatalog } from "../homebrew/catalog.ts";
import { Homebrew } from "../homebrew/homebrew.ts";
import { pickCask } from "../homebrew/matching.ts";
import { hurdleOf, wayOf } from "../homebrew/takeover.ts";
import { isThere, namesIn } from "../system/files.ts";
import { Machine } from "../system/machine.ts";
import { byName } from "../system/names.ts";
import { Shell } from "../system/shell.ts";
import type { Unreadable } from "../system/unreadable.ts";

/** The apps on a Mac, whoever installed them. Other systems have none here. */
export class Apps extends Context.Service<
  Apps,
  {
    /** `Zed.app` -> its path, wherever it is installed. */
    readonly installed: Effect.Effect<ReadonlyMap<string, string>>;
    /** Those Homebrew did not install, and whether it could take them over. */
    readonly others: Effect.Effect<readonly OtherApp[], Unreadable>;
    /** Where the apps are: `app zed` for a cask, `other Zed` for the rest. */
    readonly paths: Effect.Effect<Readonly<Record<string, string>>, Unreadable>;
  }
>()("hangar/cli/Apps") {
  static readonly layer = Layer.effect(
    Apps,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const catalog = yield* makeCatalog;
      const homebrew = yield* Homebrew;
      const machine = yield* Machine;
      const shell = yield* Shell;

      /**
       * An app, or the app of a folder that is named after it. `Adobe
       * Illustrator 2027/Adobe Illustrator.app` goes by the name of its folder.
       */
      const appIn = (
        folder: string,
        name: string
      ): Effect.Effect<readonly (readonly [string, string])[]> => {
        const inside = path.join(folder, name);
        if (name.endsWith(".app")) {
          return Effect.succeed([[name, inside]]);
        }
        return namesIn(fs, inside).pipe(
          Effect.map((names) =>
            names
              .filter(
                (one) =>
                  one.endsWith(".app") && name.startsWith(one.slice(0, -4))
              )
              .slice(0, 1)
              .map((one) => [`${name}.app`, path.join(inside, one)] as const)
          )
        );
      };

      const installed = Effect.forEach(
        machine.isMac
          ? [machine.appFolders.own, machine.appFolders.shared]
          : [],
        (folder) =>
          namesIn(fs, folder).pipe(
            Effect.flatMap(
              Effect.forEach((name) => appIn(folder, name), { concurrency: 8 })
            ),
            Effect.map((apps) => apps.flat())
          )
      ).pipe(Effect.map((found) => new Map(found.flat())));

      const plist = (app: string, key: string) =>
        shell
          .read(
            "plutil",
            "-extract",
            key,
            "raw",
            path.join(app, "Contents/Info.plist")
          )
          .pipe(
            Effect.map((text) => text.trim()),
            Effect.orElseSucceed(() => "")
          );

      /** An app that Homebrew does not know it has, and the cask it could be. */
      const describe = Effect.fnUntraced(function* (
        file: string,
        app: string,
        present: ReadonlySet<string>
      ) {
        const { apps, packages } = yield* catalog;
        const isFromStore = yield* isThere(
          fs,
          path.join(app, "Contents/_MASReceipt")
        );
        const found = {
          bundleId: yield* plist(app, "CFBundleIdentifier"),
          file,
          isFromStore,
          path: app,
          version: yield* plist(app, "CFBundleShortVersionString"),
        };
        const cask = pickCask(apps.get(file) ?? [], packages, found);
        return {
          cask: cask
            ? {
                about: cask.desc ?? "",
                homepage: cask.homepage,
                hurdle: hurdleOf(
                  cask,
                  found,
                  machine.appFolders.shared,
                  present
                ),
                name: cask.token,
                ...wayOf(cask, found),
              }
            : null,
          isFromStore,
          name: file.replace(/\.app$/u, ""),
        } satisfies OtherApp;
      });

      /** Every app that no cask names: App Store, Apple, or downloaded by hand. */
      const unnamed = Effect.gen(function* () {
        const { casks } = yield* homebrew.installed;
        const named = new Set([
          "Safari.app",
          ...casks.flatMap((cask) => appsOf(cask.artifacts)),
        ]);
        const present = new Set(casks.map(({ token }) => token));
        const apps = [...(yield* installed)]
          .filter(([file]) => !named.has(file))
          .toSorted(([a], [b]) => byName(a, b));
        return yield* Effect.forEach(
          apps,
          ([file, app]) =>
            describe(file, app, present).pipe(
              Effect.map((other) => ({
                app,
                // Homebrew does not say which apps the installer of a cask left here.
                isOwned: other.cask !== null && present.has(other.cask.name),
                other,
              }))
            ),
          { concurrency: 8 }
        );
      });

      const paths = Effect.gen(function* () {
        const { casks } = yield* homebrew.installed;
        const apps = yield* installed;
        const byCask = casks.flatMap(({ artifacts, token }) => {
          const app = apps.get(appsOf(artifacts)[0] ?? "");
          return app === undefined ? [] : [[`app ${token}`, app] as const];
        });
        const others = (yield* unnamed).map(
          ({ app, isOwned, other: { cask, name } }) =>
            [
              isOwned && cask ? `app ${cask.name}` : `other ${name}`,
              app,
            ] as const
        );
        return Object.fromEntries([...byCask, ...others]);
      });

      return Apps.of({
        installed,
        others: unnamed.pipe(
          Effect.map((all) =>
            all.filter(({ isOwned }) => !isOwned).map(({ other }) => other)
          )
        ),
        paths,
      });
    })
  );
}
