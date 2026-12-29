import { Schema } from "effect";

const OptionalList = Schema.optionalKey(
  Schema.NullOr(Schema.Array(Schema.String))
);
/** The settings of Tailscale on this machine. */
export const Prefs = Schema.Struct({
  AdvertiseRoutes: OptionalList,
  AdvertiseTags: OptionalList,
  AppConnector: Schema.optionalKey(
    Schema.Struct({ Advertise: Schema.optionalKey(Schema.Boolean) })
  ),
  ControlURL: Schema.optionalKey(Schema.String),
  CorpDNS: Schema.optionalKey(Schema.Boolean),
  ExitNodeAllowLANAccess: Schema.optionalKey(Schema.Boolean),
  ExitNodeID: Schema.optionalKey(Schema.String),
  Hostname: Schema.optionalKey(Schema.String),
  OperatorUser: Schema.optionalKey(Schema.NullOr(Schema.String)),
  RouteAll: Schema.optionalKey(Schema.Boolean),
  RunSSH: Schema.optionalKey(Schema.Boolean),
  ShieldsUp: Schema.optionalKey(Schema.Boolean),
});

const wholeInternet = new Set(["0.0.0.0/0", "::/0"]);

const on = (flag: string, isOn: boolean | undefined) =>
  isOn === true ? [flag] : [];
const value = (flag: string, text: string | null | undefined) =>
  text === undefined || text === null || text === "" ? [] : [`${flag}=${text}`];

export const lanAccess = "--exit-node-allow-lan-access";

/**
 * Tailscale demands this flag when the setting is on, and refuses it without an
 * exit node. So the setting has to be off while `tailscale up` runs.
 */
export const needsExitNode = (prefs: typeof Prefs.Type) =>
  prefs.ExitNodeAllowLANAccess === true && (prefs.ExitNodeID ?? "") === "";

/**
 * The settings of this machine as flags. `tailscale up` refuses to run with any
 * flag unless all settings that differ from the default are named too.
 */
export const settingFlags = (prefs: typeof Prefs.Type): readonly string[] => {
  const routes = prefs.AdvertiseRoutes ?? [];
  const ownRoutes = routes.filter((route) => !wholeInternet.has(route));
  const server = prefs.ControlURL ?? "";
  return [
    ...on("--accept-routes", prefs.RouteAll),
    ...on("--accept-dns=false", prefs.CorpDNS === false),
    ...value("--exit-node", prefs.ExitNodeID),
    ...on(
      lanAccess,
      needsExitNode(prefs) ? false : prefs.ExitNodeAllowLANAccess
    ),
    ...on("--ssh", prefs.RunSSH),
    ...on("--shields-up", prefs.ShieldsUp),
    ...on("--advertise-connector", prefs.AppConnector?.Advertise),
    ...on("--advertise-exit-node", ownRoutes.length < routes.length),
    ...value("--advertise-routes", ownRoutes.join(",")),
    ...value("--advertise-tags", prefs.AdvertiseTags?.join(",")),
    ...value("--hostname", prefs.Hostname),
    ...value("--operator", prefs.OperatorUser),
    ...value("--login-server", server.endsWith(".tailscale.com") ? "" : server),
  ];
};
