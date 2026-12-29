import type { OtherApp } from "../../shared/domain.ts";
import { isPackage } from "./catalog.ts";
import type { Published } from "./catalog.ts";

/** An app that is installed, whoever did that. */
export interface InstalledApp {
  readonly bundleId: string;
  /** Its file name, such as `Zed.app`. */
  readonly file: string;
  readonly isFromStore: boolean;
  readonly path: string;
  readonly version: string;
}

/** An installer Homebrew can run without anybody clicking through it. */
const runsAlone = (artifact: Published["artifacts"][number]) =>
  "pkg" in artifact ||
  ("installer" in artifact && JSON.stringify(artifact).includes('"script"'));

/** `1.2` for `v1.2 (345)`. */
const plainVersion = (version: string) =>
  version.replace(/^v/u, "").replace(/[\s,(].*$/u, "");

const isNewer = (a: string, b: string) =>
  a.localeCompare(b, "en", { numeric: true }) > 0;

const versionsOf = (cask: Published, installed: InstalledApp) => ({
  ours: plainVersion(installed.version),
  theirs: plainVersion(cask.bundle_short_version ?? cask.version),
});

/** Apps that install and update others. Homebrew would only get in their way. */
const managers = [
  {
    cask: "jetbrains-toolbox",
    isIts: (app: InstalledApp, shared: string) =>
      !app.path.startsWith(`${shared}/`) &&
      /^com\.(?:jetbrains\.|google\.android\.studio)/u.test(app.bundleId),
    name: "JetBrains Toolbox",
  },
  {
    cask: "adobe-creative-cloud",
    isIts: (app: InstalledApp) => app.bundleId.startsWith("com.adobe."),
    name: "Creative Cloud",
  },
];

/** Some vendors use another ID in the App Store: `com.onedrive-mac`. */
const hasOwnData = (
  cask: Published,
  { bundleId, isFromStore }: InstalledApp
) => {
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
  installed: InstalledApp,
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
  installed: InstalledApp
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
