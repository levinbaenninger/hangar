import {
  Clock,
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Schema,
} from "effect";

import type { OtherApp } from "../shared/domain.ts";
import { Machine } from "./machine.ts";
import { Shell, Unreadable } from "./shell.ts";

const Named = Schema.Union([
  Schema.String,
  Schema.Struct({ target: Schema.String }),
]);
/** What a cask installs. Only the apps matter here. */
export const Artifacts = Schema.Array(
  Schema.Struct({ app: Schema.optionalKey(Schema.Array(Named)) })
);

/** `Zed.app` for each app a cask installs. */
export const appsOf = (artifacts: typeof Artifacts.Type) =>
  artifacts
    .flatMap((artifact) => artifact.app ?? [])
    .map((name) => (typeof name === "string" ? name : name.target))
    .map((name) => name.slice(name.lastIndexOf("/") + 1));

const Published = Schema.Struct({
  artifacts: Schema.Array(Schema.Record(Schema.String, Schema.Unknown)),
  auto_updates: Schema.NullOr(Schema.Boolean),
  bundle_short_version: Schema.optionalKey(Schema.NullOr(Schema.String)),
  deprecated: Schema.Boolean,
  desc: Schema.NullOr(Schema.String),
  disabled: Schema.Boolean,
  homepage: Schema.String,
  token: Schema.String,
  version: Schema.String,
});
type Published = typeof Published.Type;

/** Homebrew's own list of every app it can install. */
const address = "https://formulae.brew.sh/api/cask.json";
const day = 86_400_000;

interface Installed {
  readonly bundleId: string;
  readonly path: string;
  readonly version: string;
}

/**
 * The cask for an app, when there is no doubt: it installs an app with this
 * name, mentions its bundle ID, and is the only one, or the only stable one.
 */
export const pickCask = (
  candidates: readonly Published[],
  { bundleId }: Pick<Installed, "bundleId">
) => {
  const sure = candidates.filter(
    ({ artifacts, deprecated, disabled }) =>
      !deprecated &&
      !disabled &&
      bundleId !== "" &&
      JSON.stringify(artifacts).includes(bundleId)
  );
  const stable = sure.filter(({ token }) => !token.includes("@"));
  const best = stable.length > 0 ? stable : sure;
  return best.length === 1 ? best[0] : undefined;
};

/** Homebrew adopts an app only if it is in place and, mostly, the same version. */
export const hurdleOf = (
  cask: Published,
  installed: Installed,
  shared: string
) => {
  if (!installed.path.startsWith(`${shared}/`)) {
    return "It is in your own Applications folder. Homebrew would install a second copy.";
  }
  const version =
    cask.bundle_short_version ?? cask.version.replace(/,.*$/u, "");
  return cask.auto_updates === true || version === installed.version
    ? null
    : `Homebrew has version ${version}, this is ${installed.version}. Both have to be the same.`;
};

/** Finds apps in Homebrew that were installed without it. */
export class Casks extends Context.Service<
  Casks,
  {
    readonly describe: (
      apps: ReadonlyMap<string, string>
    ) => Effect.Effect<readonly OtherApp[]>;
  }
>()("dot/cli/Casks") {
  static readonly layer = Layer.effect(
    Casks,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const machine = yield* Machine;
      const shell = yield* Shell;
      const file = machine.at("~/.cache/dot/casks.json");

      const age = Effect.gen(function* () {
        const { mtime } = yield* fs.stat(file);
        const now = yield* Clock.currentTimeMillis;
        return Option.match(mtime, {
          onNone: () => day,
          onSome: (at) => now - at.getTime(),
        });
      }).pipe(Effect.orElseSucceed(() => day));

      const download = Effect.gen(function* () {
        yield* fs.makeDirectory(path.dirname(file), { recursive: true });
        const partial = `${file}.part`;
        yield* shell.read(
          "curl",
          "-fsSL",
          "--compressed",
          "--max-time",
          "30",
          "--output",
          partial,
          address
        );
        yield* fs.rename(partial, file);
      });

      /** App file name -> the casks that install it. */
      const byApp = yield* Effect.gen(function* () {
        if ((yield* age) >= day) {
          // An older list is fine when there is no connection.
          yield* Effect.ignore(download);
        }
        const casks = yield* fs
          .readFileString(file)
          .pipe(
            Effect.flatMap(
              Schema.decodeEffect(
                Schema.fromJsonString(Schema.Array(Published))
              )
            )
          );
        const found = new Map<string, Published[]>();
        for (const cask of casks) {
          const apps = yield* Schema.decodeEffect(Artifacts)(
            cask.artifacts
          ).pipe(
            Effect.map(appsOf),
            Effect.orElseSucceed((): string[] => [])
          );
          for (const app of apps) {
            found.set(app, [...(found.get(app) ?? []), cask]);
          }
        }
        return found;
      }).pipe(
        Effect.mapError((error) => new Unreadable({ message: error.message })),
        Effect.orElseSucceed(() => new Map<string, Published[]>()),
        Effect.cachedWithTTL("6 hours")
      );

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

      const describe = Effect.fn("Casks.describe")(function* (
        apps: ReadonlyMap<string, string>
      ) {
        const casks = yield* byApp;
        return yield* Effect.forEach(
          apps,
          Effect.fnUntraced(function* ([fileName, app]) {
            const isFromStore = yield* fs
              .exists(path.join(app, "Contents/_MASReceipt"))
              .pipe(Effect.orElseSucceed(() => false));
            const name = fileName.replace(/\.app$/u, "");
            const candidates = casks.get(fileName) ?? [];
            if (isFromStore || candidates.length === 0) {
              return { cask: null, isFromStore, name } satisfies OtherApp;
            }
            const installed = {
              bundleId: yield* plist(app, "CFBundleIdentifier"),
              path: app,
              version: yield* plist(app, "CFBundleShortVersionString"),
            };
            const cask = pickCask(candidates, installed);
            return {
              cask: cask
                ? {
                    about: cask.desc ?? "",
                    homepage: cask.homepage,
                    hurdle: hurdleOf(
                      cask,
                      installed,
                      machine.appFolders.shared
                    ),
                    name: cask.token,
                  }
                : null,
              isFromStore,
              name,
            } satisfies OtherApp;
          }),
          { concurrency: 8 }
        );
      });

      return Casks.of({ describe });
    })
  );
}
