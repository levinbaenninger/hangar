import { Clock, Effect, FileSystem, Path, Schema } from "effect";

import { changedAt } from "../system/files.ts";
import { Machine } from "../system/machine.ts";
import { Shell } from "../system/shell.ts";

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

/** An app as Homebrew offers it. */
const Published = Schema.Struct({
  artifacts: Schema.Array(Schema.Record(Schema.String, Schema.Unknown)),
  auto_updates: Schema.NullOr(Schema.Boolean),
  bundle_short_version: Schema.optionalKey(Schema.NullOr(Schema.String)),
  deprecated: Schema.Boolean,
  deprecation_replacement_cask: Schema.optionalKey(
    Schema.NullOr(Schema.String)
  ),
  desc: Schema.NullOr(Schema.String),
  disabled: Schema.Boolean,
  homepage: Schema.String,
  name: Schema.optionalKey(Schema.Array(Schema.String)),
  token: Schema.String,
  version: Schema.String,
});
export type Published = typeof Published.Type;

/** Runs an installer, so Homebrew does not know which apps come out of it. */
export const isPackage = ({ artifacts }: Published) =>
  artifacts.some((artifact) => "pkg" in artifact || "installer" in artifact) &&
  !artifacts.some((artifact) => "app" in artifact);

/** Homebrew's own list of every app it can install. */
const address = "https://formulae.brew.sh/api/cask.json";
const day = 86_400_000;

/** Reads that list, from a copy that is at most a day old. */
export const makeCatalog = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const machine = yield* Machine;
  const shell = yield* Shell;
  const cache = machine.at("~/.cache/hangar/casks.json");

  const age = Effect.gen(function* () {
    const at = changedAt(yield* fs.stat(cache));
    return at === null ? day : (yield* Clock.currentTimeMillis) - at;
  }).pipe(Effect.orElseSucceed(() => day));

  const download = Effect.gen(function* () {
    yield* fs.makeDirectory(path.dirname(cache), { recursive: true });
    const partial = `${cache}.part`;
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
    yield* fs.rename(partial, cache);
  });

  /** The casks by the app they install, and those that run an installer. */
  return yield* Effect.gen(function* () {
    if ((yield* age) >= day) {
      // An older list is fine when there is no connection.
      yield* Effect.ignore(download);
    }
    const casks = yield* fs
      .readFileString(cache)
      .pipe(
        Effect.flatMap(
          Schema.decodeEffect(Schema.fromJsonString(Schema.Array(Published)))
        )
      );
    const apps = new Map<string, Published[]>();
    for (const cask of casks) {
      const names = yield* Schema.decodeEffect(Artifacts)(cask.artifacts).pipe(
        Effect.map(appsOf),
        Effect.orElseSucceed((): string[] => [])
      );
      for (const app of names) {
        apps.set(app, [...(apps.get(app) ?? []), cask]);
      }
    }
    return { apps, packages: casks.filter(isPackage) };
  }).pipe(
    Effect.orElseSucceed(() => ({
      apps: new Map<string, Published[]>(),
      packages: [],
    })),
    Effect.cachedWithTTL("6 hours")
  );
});
