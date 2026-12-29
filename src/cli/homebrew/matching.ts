import { isPackage } from "./catalog.ts";
import type { Published } from "./catalog.ts";
import type { InstalledApp } from "./takeover.ts";

/** `com.zed` for `com.zed.Editor`, but `io.github.me` where many share a host. */
const vendorOf = (bundleId: string) => {
  const parts = bundleId.split(".");
  return parts.slice(0, parts[1] === "github" ? 3 : 2).join(".");
};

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
  { bundleId, file }: Pick<InstalledApp, "bundleId" | "file">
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
  { bundleId, file }: Pick<InstalledApp, "bundleId" | "file">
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
  app: Pick<InstalledApp, "bundleId" | "file">
) => pickApp(casks, app) ?? pickPackage(packages, app);
