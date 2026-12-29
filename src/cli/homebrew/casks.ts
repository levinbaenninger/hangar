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

import type { OtherApp } from "../../shared/domain.ts";
import { Machine } from "../system/machine.ts";
import { Shell, Unreadable } from "../system/shell.ts";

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

/** Homebrew's own list of every app it can install. */
const address = "https://formulae.brew.sh/api/cask.json";
const day = 86_400_000;

interface Installed {
  readonly bundleId: string;
  /** Its file name, such as `Zed.app`. */
  readonly file: string;
  readonly isFromStore: boolean;
  readonly path: string;
  readonly version: string;
}

/** Runs an installer, so Homebrew does not know which apps come out of it. */
const isPackage = ({ artifacts }: Published) =>
  artifacts.some((artifact) => "pkg" in artifact || "installer" in artifact) &&
  !artifacts.some((artifact) => "app" in artifact);

/** `com.zed` for `com.zed.Editor`, but `io.github.me` where many share a host. */
const vendorOf = (bundleId: string) => {
  const parts = bundleId.split(".");
  return parts.slice(0, parts[1] === "github" ? 3 : 2).join(".");
};

/** An installer Homebrew can run without anybody clicking through it. */
const runsAlone = (artifact: Published["artifacts"][number]) =>
  "pkg" in artifact ||
  ("installer" in artifact && JSON.stringify(artifact).includes('"script"'));

const mentions = ({ artifacts }: Published, id: string) => {
  const literal = id.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
  return (
    id.includes(".") &&
    new RegExp(String.raw`(?<![\w.-])${literal}(?![\w-])`, "u").test(
      JSON.stringify(artifacts)
    )
  );
};

/** The one meant by most people: no `@beta`, and `zoom` over `zoom-for-it-admins`. */
const plainest = (casks: readonly Published[], app: string) => {
  const stable = casks.filter(({ token }) => !token.includes("@"));
  const best = stable.length > 0 ? stable : casks;
  if (best.length === 1) {
    return best[0];
  }
  const packages = best.filter(isPackage);
  if (packages.length < best.length) {
    return;
  }
  const title = app.replace(/\.app$/u, "");
  return (
    packages.find(({ name = [] }) => name.includes(title)) ??
    packages.find(({ token }) =>
      packages.every(
        (other) => other.token === token || other.token.startsWith(`${token}-`)
      )
    )
  );
};

/**
 * The cask for an app, when there is no doubt. It has to mention the bundle ID,
 * and be the only one. Where one cask alone has an app of this name, the same
 * vendor is enough. One that Homebrew gave up counts only without another.
 */
const pickApp = (
  casks: readonly Published[],
  { bundleId, file }: Pick<Installed, "bundleId" | "file">
) => {
  const able = casks.filter(({ disabled }) => !disabled);
  const sure = able.filter((cask) => mentions(cask, bundleId));
  const [only, ...others] = able;
  const isAlone =
    only !== undefined &&
    others.length === 0 &&
    !isPackage(only) &&
    JSON.stringify(only.artifacts).includes(`${vendorOf(bundleId)}.`);
  const found = sure.length === 0 && isAlone && bundleId !== "" ? able : sure;
  const current = found.filter(({ deprecated }) => !deprecated);
  return plainest(current.length > 0 ? current : found, file);
};

/** The cask whose installer brought an app here, if it names the app at all. */
const pickPackage = (
  packages: readonly Published[],
  { bundleId, file }: Pick<Installed, "bundleId" | "file">
) =>
  plainest(
    packages.filter(
      (cask) =>
        !cask.disabled &&
        !cask.deprecated &&
        (mentions(cask, bundleId) ||
          JSON.stringify(cask.artifacts).includes(`"/Applications/${file}"`))
    ),
    file
  );

/** The cask for an app, one that has the app itself before an installer. */
export const pickCask = (
  casks: readonly Published[],
  packages: readonly Published[],
  app: Pick<Installed, "bundleId" | "file">
) => pickApp(casks, app) ?? pickPackage(packages, app);

/** `1.2` for `v1.2 (345)`. */
const plainVersion = (version: string) =>
  version.replace(/^v/u, "").replace(/[\s,(].*$/u, "");

const isNewer = (a: string, b: string) =>
  a.localeCompare(b, "en", { numeric: true }) > 0;

const versionsOf = (cask: Published, installed: Installed) => ({
  ours: plainVersion(installed.version),
  theirs: plainVersion(cask.bundle_short_version ?? cask.version),
});

/** Apps that install and update others. Homebrew would only get in their way. */
const managers = [
  {
    cask: "jetbrains-toolbox",
    isIts: (app: Installed, shared: string) =>
      !app.path.startsWith(`${shared}/`) &&
      /^com\.(?:jetbrains\.|google\.android\.studio)/u.test(app.bundleId),
    name: "JetBrains Toolbox",
  },
  {
    cask: "adobe-creative-cloud",
    isIts: (app: Installed) => app.bundleId.startsWith("com.adobe."),
    name: "Creative Cloud",
  },
];

/** Some vendors use another ID in the App Store: `com.onedrive-mac`. */
const hasOwnData = (cask: Published, { bundleId, isFromStore }: Installed) => {
  const plain = bundleId.replace(/-[^-.]+$/u, "");
  return (
    isFromStore &&
    plain !== bundleId &&
    JSON.stringify(cask.artifacts).includes(`"${plain}"`)
  );
};

/** Why Homebrew can't take over an app as it is now. */
export const hurdleOf = (
  cask: Published,
  installed: Installed,
  shared: string,
  others: ReadonlySet<string> = new Set()
) => {
  if (cask.deprecated) {
    const next = cask.deprecation_replacement_cask ?? "";
    if (next === "") {
      return "Homebrew no longer offers it.";
    }
    return `It is discontinued. ${next} replaces it${others.has(next) ? ", and you have that already" : ""}.`;
  }
  const manager = managers.find(
    (one) => others.has(one.cask) && one.isIts(installed, shared)
  );
  if (manager) {
    return `${manager.name} installs and updates it.`;
  }
  if (!installed.path.startsWith(`${shared}/`)) {
    return "It is in your own Applications folder. Homebrew would install a second copy.";
  }
  if (isPackage(cask) && !cask.artifacts.some(runsAlone)) {
    return "Homebrew only downloads its installer.";
  }
  if (hasOwnData(cask, installed)) {
    return "The App Store version keeps its own data. You would set it up again.";
  }
  const { ours, theirs } = versionsOf(cask, installed);
  // Adopting leaves the app as it is, so an older version does no harm there.
  const isAdopted = !(isPackage(cask) || installed.isFromStore);
  return isNewer(ours, theirs) && !(isAdopted && cask.auto_updates === true)
    ? `Homebrew still has the older version ${theirs}.`
    : null;
};

/** How Homebrew takes over an app that has no hurdle. */
export const wayOf = (
  cask: Published,
  installed: Installed
): Pick<NonNullable<OtherApp["cask"]>, "change" | "needsTerminal" | "way"> => {
  const { ours, theirs } = versionsOf(cask, installed);
  const change = installed.isFromStore
    ? "Replaces the App Store version. A purchase there may not carry over."
    : "";
  if (isPackage(cask)) {
    return {
      change:
        change ||
        "Runs Homebrew's installer over the app, which may update it.",
      needsTerminal: true,
      way: "install",
    };
  }
  if (installed.isFromStore) {
    // The App Store installs as root.
    return { change, needsTerminal: true, way: "replace" };
  }
  if (cask.auto_updates !== true && isNewer(theirs, ours)) {
    return {
      change: `Replaces version ${ours} with ${theirs}.`,
      needsTerminal: false,
      way: "replace",
    };
  }
  return { change, needsTerminal: false, way: "adopt" };
};

/** Finds apps in Homebrew that were installed without it. */
export class Casks extends Context.Service<
  Casks,
  {
    readonly describe: (
      apps: ReadonlyMap<string, string>,
      /** The casks that are installed. */
      installed: ReadonlySet<string>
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
      const cache = machine.at("~/.cache/dot/casks.json");

      const age = Effect.gen(function* () {
        const { mtime } = yield* fs.stat(cache);
        const now = yield* Clock.currentTimeMillis;
        return Option.match(mtime, {
          onNone: () => day,
          onSome: (at) => now - at.getTime(),
        });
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
      const published = yield* Effect.gen(function* () {
        if ((yield* age) >= day) {
          // An older list is fine when there is no connection.
          yield* Effect.ignore(download);
        }
        const casks = yield* fs
          .readFileString(cache)
          .pipe(
            Effect.flatMap(
              Schema.decodeEffect(
                Schema.fromJsonString(Schema.Array(Published))
              )
            )
          );
        const apps = new Map<string, Published[]>();
        for (const cask of casks) {
          const names = yield* Schema.decodeEffect(Artifacts)(
            cask.artifacts
          ).pipe(
            Effect.map(appsOf),
            Effect.orElseSucceed((): string[] => [])
          );
          for (const app of names) {
            apps.set(app, [...(apps.get(app) ?? []), cask]);
          }
        }
        return { apps, packages: casks.filter(isPackage) };
      }).pipe(
        Effect.mapError((error) => new Unreadable({ message: error.message })),
        Effect.orElseSucceed(() => ({
          apps: new Map<string, Published[]>(),
          packages: [],
        })),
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
        apps: ReadonlyMap<string, string>,
        present: ReadonlySet<string>
      ) {
        const { apps: byApp, packages } = yield* published;
        return yield* Effect.forEach(
          apps,
          Effect.fnUntraced(function* ([file, app]) {
            const isFromStore = yield* fs
              .exists(path.join(app, "Contents/_MASReceipt"))
              .pipe(Effect.orElseSucceed(() => false));
            const name = file.replace(/\.app$/u, "");
            const installed = {
              bundleId: yield* plist(app, "CFBundleIdentifier"),
              file,
              isFromStore,
              path: app,
              version: yield* plist(app, "CFBundleShortVersionString"),
            };
            const cask = pickCask(byApp.get(file) ?? [], packages, installed);
            return {
              cask: cask
                ? {
                    about: cask.desc ?? "",
                    homepage: cask.homepage,
                    hurdle: hurdleOf(
                      cask,
                      installed,
                      machine.appFolders.shared,
                      present
                    ),
                    name: cask.token,
                    ...wayOf(cask, installed),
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
