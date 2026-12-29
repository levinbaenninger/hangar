import { isDeepStrictEqual } from "node:util";

import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Result,
  Schema,
} from "effect";

import type {
  Item,
  ItemKey,
  ItemState,
  Kind,
  OtherApp,
  Overview,
  Section,
  TrackedFile,
} from "../shared/domain.ts";
import { ListLine, canHaveProfile, shortName } from "../shared/domain.ts";
import { DotError } from "../shared/rpc.ts";
import { maskWord } from "./agents/definitions.ts";
import { Skills, bundledName } from "./agents/skills.ts";
import { Artifacts, Casks, appsOf } from "./homebrew/casks.ts";
import {
  McpServer as McpServerSchema,
  Lists,
  agentsLine,
} from "./lists/lists.ts";
import type { McpServer } from "./lists/lists.ts";
import { makeReadData } from "./system/data.ts";
import { Machine } from "./system/machine.ts";
import { Shell } from "./system/shell.ts";
import type { Command } from "./system/shell.ts";
import { Unreadable } from "./system/unreadable.ts";

type Notes = Readonly<Record<string, string>>;

/** What a kind should have and what it has: name -> note. */
interface Found {
  readonly wanted: Notes;
  readonly installed: Notes;
}

const kinds: readonly Kind[] = ["app", "tool", "skill", "plugin", "mcp", "npm"];

const McpServers = Schema.Record(Schema.String, McpServerSchema);
const ClaudeJson = Schema.Struct({
  mcpServers: Schema.optionalKey(McpServers),
});
const CodexToml = Schema.Struct({
  mcp_servers: Schema.optionalKey(McpServers),
});
const NpmPackages = Schema.Array(
  Schema.Struct({ name: Schema.String, version: Schema.String })
);
const BrewInfo = Schema.Struct({
  casks: Schema.Array(
    Schema.Struct({
      artifacts: Artifacts,
      desc: Schema.NullOr(Schema.String),
      full_token: Schema.String,
      homepage: Schema.NullOr(Schema.String),
      name: Schema.Array(Schema.String),
      token: Schema.String,
    })
  ),
  formulae: Schema.Array(
    Schema.Struct({
      desc: Schema.NullOr(Schema.String),
      full_name: Schema.String,
      homepage: Schema.NullOr(Schema.String),
    })
  ),
});

const words = (output: string) => output.split(/\s+/u).filter(Boolean);
const blank = (names: Iterable<string>): Notes =>
  Object.fromEntries([...names].map((name) => [name, ""]));
const byName = (a: string, b: string) =>
  a.toLowerCase().localeCompare(b.toLowerCase(), "en");

/** An entry of mcp.toml in the form Claude Code stores it. */
export const claudeServer = (server: McpServer) =>
  server.url === undefined
    ? {
        args: server.args ?? [],
        command: server.command ?? "",
        type: "stdio",
        ...(server.env && { env: server.env }),
      }
    : { type: "http", url: server.url };

/** One line for a list, which must not show the secrets of a server either. */
const describeServer = ({ args = [], command = "", url }: McpServer) =>
  [url ?? command, ...(url === undefined ? args : [])]
    .map((word, index, all) => maskWord(word, all[index - 1]))
    .join(" ");

const serverNotes = (
  servers: readonly (readonly [string, McpServer])[]
): Notes =>
  Object.fromEntries(
    servers.map(([name, server]) => [name, describeServer(server)])
  );

/** How the lists of profiles name the things of each kind. */
const listNames: Record<Kind, string> = {
  app: "cask",
  mcp: "mcp",
  npm: "npm",
  plugin: "plugin",
  skill: "skill",
  tool: "brew",
};

const removalOf = (
  kind: Kind,
  state: ItemState,
  source: string
): Item["remove"] => {
  if (state === "missing") {
    return "unlist";
  }
  if (state === "away") {
    return null;
  }
  // Without a source another app put the skill there, and would put it back.
  const isForeign = kind === "skill" && source === "" && state !== "listed";
  return state === "included" || isForeign ? null : "uninstall";
};

/** What each item comes with, for those that are not installed on their own. */
interface Known extends Found {
  readonly ignored: Notes;
  readonly hosts: Notes;
  /** Names that only some machines want. */
  readonly limited: ReadonlySet<string>;
}

/** How a name stands in the lists of profiles. Homebrew's go without their tap. */
const profileKey = (kind: Kind, name: string) =>
  canHaveProfile(kind) ? shortName(name) : name;

const stateOf = (kind: Kind, name: string, known: Known): ItemState => {
  if (name in known.wanted) {
    return name in known.installed ? "listed" : "missing";
  }
  if (known.limited.has(profileKey(kind, name))) {
    return name in known.installed ? "elsewhere" : "away";
  }
  if (name in known.hosts) {
    return "included";
  }
  return name in known.ignored ? "ignored" : "unlisted";
};

/** What is installed, compared with what the lists say. */
export class Inventory extends Context.Service<
  Inventory,
  {
    readonly find: (kind: Kind) => Effect.Effect<Found, Unreadable>;
    readonly sections: Effect.Effect<readonly Section[], Unreadable>;
    readonly overview: Effect.Effect<Overview, Unreadable>;
    /** Where the installed apps are, by item id. */
    readonly appPaths: Effect.Effect<
      Readonly<Record<string, string>>,
      Unreadable
    >;
    /** Puts an installed item on its list and says which line that was. */
    readonly keep: (
      item: ItemKey
    ) => Effect.Effect<ListLine, DotError | Unreadable>;
    readonly ignore: (
      item: ItemKey
    ) => Effect.Effect<ListLine, DotError | Unreadable>;
    readonly otherApps: Effect.Effect<readonly OtherApp[], Unreadable>;
    /** The names of a kind that are here, also when their setup is incomplete. */
    readonly present: (
      kind: Kind
    ) => Effect.Effect<ReadonlySet<string>, Unreadable>;
    /** Takes MCP servers out of the agents that have them. */
    readonly serverRemovals: (
      names: readonly string[]
    ) => Effect.Effect<readonly Command[], Unreadable>;
    /** Asks Homebrew again next time, after something changed. */
    readonly forget: Effect.Effect<void>;
  }
>()("dot/cli/Inventory") {
  static readonly layer = Layer.effect(
    Inventory,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const casks = yield* Casks;
      const lists = yield* Lists;
      const skills = yield* Skills;
      const machine = yield* Machine;
      const shell = yield* Shell;

      const file = yield* makeReadData;

      const brewPrefix = shell.which("brew").pipe(
        Effect.flatMap(
          Option.match({
            onNone: () =>
              Effect.fail(
                new Unreadable({ message: "Homebrew is not installed" })
              ),
            onSome: (brew) => Effect.succeed(path.dirname(path.dirname(brew))),
          })
        )
      );

      // The page asks for the overview and the icons at the same time.
      const [brewInfo, forget] = yield* shell
        .read("brew", "info", "--json=v2", "--installed")
        .pipe(
          Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(BrewInfo))),
          Effect.catchTag("SchemaError", (error) =>
            Effect.fail(
              new Unreadable({ message: `brew info: ${error.message}` })
            )
          ),
          Effect.cachedInvalidateWithTTL("30 seconds")
        );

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
        return fs.readDirectory(inside).pipe(
          Effect.orElseSucceed((): string[] => []),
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

      /** App name -> its path, wherever it is installed. */
      const installedApps = Effect.gen(function* () {
        const folders = machine.isMac
          ? [machine.appFolders.own, machine.appFolders.shared]
          : [];
        const found = yield* Effect.forEach(folders, (folder) =>
          fs.readDirectory(folder).pipe(
            Effect.orElseSucceed(() => []),
            Effect.flatMap((names) =>
              Effect.forEach(names, (name) => appIn(folder, name), {
                concurrency: 8,
              })
            ),
            Effect.map((apps) => apps.flat())
          )
        );
        return new Map(found.flat());
      });

      const app = Effect.gen(function* () {
        if (!machine.isMac) {
          return { installed: {}, wanted: {} };
        }
        const wanted = yield* shell.read(
          "brew",
          "bundle",
          "list",
          "--cask",
          `--file=${lists.brewfile}`
        );
        const caskroom = path.join(yield* brewPrefix, "Caskroom");
        const entries = yield* fs
          .readDirectoryEntries(caskroom)
          .pipe(Effect.orElseSucceed(() => []));
        // A renamed cask leaves a link with its old name behind; skip those.
        const installed = entries
          .filter((entry) => entry.type === "Directory")
          .map((entry) => entry.name);
        return { installed: blank(installed), wanted: blank(words(wanted)) };
      });

      const tool = Effect.gen(function* () {
        const [list, leaves, prefix] = yield* Effect.all(
          [
            shell.read(
              "brew",
              "bundle",
              "list",
              "--formula",
              `--file=${lists.brewfile}`
            ),
            shell.read("brew", "leaves", "--installed-on-request"),
            brewPrefix,
          ],
          { concurrency: "unbounded" }
        );
        const wanted = words(list);
        // A listed tool counts as installed even when another one pulled it in.
        // opt/ also has the aliases, such as python for python@3.15.
        const present = new Map<string, string>();
        for (const name of wanted) {
          const real = yield* fs
            .realPath(path.join(prefix, "opt", shortName(name)))
            .pipe(Effect.option);
          if (Option.isSome(real)) {
            present.set(name, path.basename(path.dirname(real.value)));
          }
        }
        const covered = new Set(present.values());
        const extra = words(leaves).filter(
          (name) => !covered.has(shortName(name))
        );
        return {
          installed: blank([...extra, ...present.keys()]),
          wanted: blank(wanted),
        };
      });

      const skill = Effect.gen(function* () {
        const agents = yield* lists.agents;
        const [shared, claude, sources, bundled] = yield* Effect.all([
          skills.shared,
          skills.claude,
          skills.sources,
          skills.bundled,
        ]);
        const inPlugin = new Set(
          bundled.map(({ name, repo }) => `${repo} ${name}`)
        );
        const linked = new Set(claude);
        const found = [...new Set([...shared, ...claude])].filter(
          // Listed for Claude too, so its link has to be there.
          (name) => !(name in agents.skills) || linked.has(name)
        );
        const codexOnly = Object.entries(agents["codex-skills"]).map(
          ([name, source]) =>
            [
              name,
              inPlugin.has(`${source} ${name}`)
                ? `${source}, for Codex. Claude Code has the plugin.`
                : `${source}, Codex only`,
            ] as const
        );
        return {
          installed: Object.fromEntries(
            found.map((name) => [name, sources[name] ?? ""])
          ),
          wanted: { ...agents.skills, ...Object.fromEntries(codexOnly) },
        };
      });

      const plugin = Effect.gen(function* () {
        const agents = yield* lists.agents;
        return {
          installed: blank(Object.keys(yield* skills.plugins)),
          wanted: agents["claude-plugins"],
        };
      });

      const mcpServers = Effect.gen(function* () {
        const { mcpServers: claude = {} } = yield* file(
          "~/.claude.json",
          ClaudeJson,
          {}
        );
        const { mcp_servers: codex = {} } = yield* file(
          "~/.codex/config.toml",
          CodexToml,
          {}
        );
        return { claude, codex };
      });

      const mcp = Effect.gen(function* () {
        const wanted = yield* lists.mcp;
        const { claude, codex } = yield* mcpServers;
        const installed = Object.entries({ ...codex, ...claude }).filter(
          ([name]) => {
            const server = wanted[name];
            if (!server) {
              return true;
            }
            const here: Record<string, unknown> = codex[name] ?? {};
            return (
              isDeepStrictEqual(
                claude[name] && claudeServer(claude[name]),
                claudeServer(server)
              ) &&
              Object.entries(server).every(([field, value]) =>
                isDeepStrictEqual(here[field], value)
              )
            );
          }
        );
        return {
          installed: serverNotes(installed),
          wanted: serverNotes(Object.entries(wanted)),
        };
      });

      const npm = Effect.gen(function* () {
        const agents = yield* lists.agents;
        const output = yield* shell.read("vp", "list", "-g", "--json");
        const packages = yield* Schema.decodeEffect(
          Schema.fromJsonString(NpmPackages)
        )(output).pipe(
          Effect.mapError(
            (error) => new Unreadable({ message: `vp list: ${error.message}` })
          )
        );
        return {
          installed: Object.fromEntries(
            packages.map((entry) => [entry.name, entry.version])
          ),
          wanted: agents.npm,
        };
      });

      const looks: Record<Kind, Effect.Effect<Found, Unreadable>> = {
        app,
        mcp,
        npm,
        plugin,
        skill,
        tool,
      };
      const find = (kind: Kind) => looks[kind];

      /** The line that puts an item on its list, or why there is none. */
      const keepLine = Effect.fnUntraced(function* (kind: Kind, name: string) {
        switch (kind) {
          case "app": {
            // A new machine finds a cask from a tap only by its full name.
            const full = yield* brewInfo.pipe(
              Effect.map(
                (info) =>
                  info.casks.find(({ token }) => token === name)?.full_token
              ),
              Effect.orElseSucceed(() => name)
            );
            return new ListLine({
              file: "Brewfile",
              line: `cask "${full ?? name}" if OS.mac?`,
            });
          }
          case "tool": {
            return new ListLine({ file: "Brewfile", line: `brew "${name}"` });
          }
          case "skill": {
            const source = (yield* skills.sources)[name] ?? "";
            return source
              ? agentsLine("skills", name, source)
              : "Another app installed this skill, so only that app can bring it back.";
          }
          case "plugin": {
            return agentsLine(
              "claude-plugins",
              name,
              yield* skills.marketSource(name)
            );
          }
          case "npm": {
            return agentsLine("npm", name, "");
          }
          case "mcp": {
            return "To keep it, copy it into agents/mcp.toml.";
          }
          default: {
            return kind satisfies never;
          }
        }
      });

      /** What the items of a kind belong with, and which app brought them. */
      const relations = Effect.fnUntraced(function* (
        kind: Kind,
        installed: Notes
      ): Effect.fn.Return<
        { readonly hosts: Notes; readonly origins: Notes },
        Unreadable
      > {
        if (kind === "app" || kind === "tool") {
          const type = kind === "app" ? "cask " : "brew ";
          const origins: Notes = Object.fromEntries(
            [...(yield* lists.headings)]
              .filter(([entry]) => entry.startsWith(type))
              // `dot add` puts everything under one heading, which says nothing.
              .filter(([, heading]) => !heading.startsWith("Added with"))
              .map(([entry, heading]) => [entry.slice(type.length), heading])
          );
          return { hosts: {}, origins };
        }
        if (kind !== "skill") {
          return { hosts: {}, origins: {} };
        }
        const agents = yield* lists.agents;
        const apps = new Map(
          [...(yield* installedApps).keys()].map((name) => {
            const title = name.replace(/\.app$/iu, "");
            return [title.toLowerCase(), title] as const;
          })
        );
        const own = yield* skills.own;
        const hosts = Object.entries(installed).flatMap(([name, source]) => {
          const host = own.has(name) ? "your dotfiles" : apps.get(name);
          return source !== "" || host === undefined
            ? []
            : [[name, host] as const];
        });
        return {
          hosts: Object.fromEntries(hosts),
          origins: {
            ...installed,
            ...agents["codex-skills"],
            ...agents.skills,
          },
        };
      });

      /** Which items of a kind only one profile wants: name -> profile. */
      const profilesOf = Effect.fnUntraced(function* (kind: Kind) {
        const type = `${listNames[kind]} `;
        return new Map(
          [...(yield* lists.itemProfiles)]
            .filter(([entry]) => entry.startsWith(type))
            .map(([entry, profile]) => [entry.slice(type.length), profile])
        );
      });

      /** Which items of a kind only some machines want, by short name. */
      const limitsOf = Effect.fnUntraced(function* (kind: Kind) {
        const type = `${listNames[kind]} `;
        return new Map(
          [...(yield* lists.limits)]
            .filter(([entry]) => entry.startsWith(type))
            .map(([entry, limit]) => [entry.slice(type.length), limit])
        );
      });

      /**
       * What Homebrew knows about these. It answers nothing at all when it does
       * not know one of them, so that one is left out and the rest asked again.
       */
      const askBrew = (
        type: "--cask" | "--formula",
        names: readonly string[]
      ): Effect.Effect<typeof BrewInfo.Type> =>
        names.length === 0
          ? Effect.succeed({ casks: [], formulae: [] })
          : shell.read("brew", "info", "--json=v2", type, ...names).pipe(
              Effect.flatMap(
                Schema.decodeEffect(Schema.fromJsonString(BrewInfo))
              ),
              Effect.catch(({ message }) => {
                const known = names.filter(
                  (name) =>
                    !new RegExp(`["']${RegExp.escape(name)}["']`, "u").test(
                      message
                    )
                );
                return askBrew(type, known.length < names.length ? known : []);
              })
            );

      /** Names and descriptions of what only other machines have. */
      const awayInfo = yield* lists.limits.pipe(
        Effect.flatMap((limits) => {
          // A tap that is not here is unknown too.
          const names = (type: string) =>
            [...limits]
              .filter(([entry]) => entry.startsWith(`${type} `))
              .map(([, { name }]) => name)
              .filter((name) => !name.includes("/"));
          return Effect.all(
            [
              askBrew("--cask", names("cask")),
              askBrew("--formula", names("brew")),
            ],
            { concurrency: "unbounded" }
          );
        }),
        Effect.map(([apps, tools]) => ({
          casks: apps.casks,
          formulae: tools.formulae,
        })),
        // They only miss their descriptions then.
        Effect.orElseSucceed(() => ({ casks: [], formulae: [] })),
        Effect.cachedWithTTL("1 hour")
      );

      /** Skills of plugins, without those that are listed on their own too. */
      const bundledSkills = Effect.fnUntraced(function* (
        items: readonly Item[]
      ) {
        const alone = new Set(
          items.map(({ name, origin }) => `${origin} ${name}`)
        );
        return (yield* skills.bundled)
          .filter(({ name, repo }) => !alone.has(`${repo} ${name}`))
          .map((one): Item => ({
            about: "",
            homepage: null,
            keep: `Comes with ${one.plugin}.`,
            kind: "skill",
            name: bundledName(one),
            note: `Comes with the plugin ${one.plugin}`,
            only: "",
            origin: one.plugin,
            profile: null,
            remove: null,
            state: "included",
            title: one.name,
          }))
          .toSorted((a, b) => byName(a.title, b.title));
      });

      const section = Effect.fnUntraced(function* (kind: Kind, ignored: Notes) {
        const result = yield* Effect.result(find(kind));
        if (Result.isFailure(result)) {
          return {
            error: result.failure.message,
            items: [],
            kind,
          } satisfies Section;
        }
        const { installed, wanted } = result.success;
        const { hosts, origins } = yield* relations(kind, installed);
        const profiles = yield* profilesOf(kind);
        const limits = yield* limitsOf(kind);
        const limited = new Set(limits.keys());
        const here = [
          ...new Set([...Object.keys(wanted), ...Object.keys(installed)]),
        ];
        const known = new Set(here.map((name) => profileKey(kind, name)));
        const names = [
          ...here,
          ...[...limits]
            .filter(([key]) => !known.has(key))
            .map(([, { name }]) => (kind === "app" ? shortName(name) : name)),
        ].toSorted(byName);
        const items = yield* Effect.forEach(
          names,
          Effect.fnUntraced(function* (name) {
            const state = stateOf(kind, name, {
              hosts,
              ignored,
              installed,
              limited,
              wanted,
            });
            const source = installed[name] ?? "";
            const notes: Partial<Record<ItemState, string>> = {
              ignored: ignored[name] ?? "",
              included: `Comes with ${hosts[name] ?? "an app"}`,
            };
            return {
              about: "",
              homepage: null,
              keep: yield* keepLine(kind, name),
              kind,
              name,
              note: notes[state] ?? ((wanted[name] ?? "") || source),
              only: limits.get(profileKey(kind, name))?.only ?? "",
              origin: origins[shortName(name)] ?? "",
              profile: profiles.get(profileKey(kind, name)) ?? null,
              remove: removalOf(kind, state, source),
              state,
              title: name,
            } satisfies Item;
          })
        );
        const isSkill = kind === "skill";
        return {
          error: null,
          items: isSkill ? [...items, ...(yield* bundledSkills(items))] : items,
          kind,
        } satisfies Section;
      });

      const sections = Effect.gen(function* () {
        const { ignore: ignored } = yield* lists.agents;
        return yield* Effect.forEach(kinds, (kind) => section(kind, ignored), {
          concurrency: "unbounded",
        });
      });

      /** Apps Homebrew did not install: App Store, Apple, or downloaded by hand. */
      const appsBesideBrew = Effect.fnUntraced(function* (
        info: typeof BrewInfo.Type
      ) {
        const known = new Set([
          "Safari.app",
          ...info.casks.flatMap((cask) => appsOf(cask.artifacts)),
        ]);
        const others = [...(yield* installedApps)].filter(
          ([name]) => !known.has(name)
        );
        return new Map(others.toSorted(([a], [b]) => byName(a, b)));
      });

      /** The same apps with what Homebrew knows about them, and their paths. */
      const matched = Effect.gen(function* () {
        const info = yield* brewInfo;
        const apps = yield* appsBesideBrew(info);
        const present = new Set(info.casks.map(({ token }) => token));
        const described = yield* casks.describe(apps, present);
        return described.map((other) => ({
          // Homebrew does not say which apps the installer of a cask left here.
          isOwned: other.cask !== null && present.has(other.cask.name),
          other,
          path: apps.get(`${other.name}.app`) ?? "",
        }));
      });

      const otherApps = matched.pipe(
        Effect.map((all) =>
          all.filter(({ isOwned }) => !isOwned).map(({ other }) => other)
        )
      );

      const appPaths = Effect.gen(function* () {
        const info = yield* brewInfo;
        const apps = yield* installedApps;
        const byCask = info.casks.flatMap((cask) =>
          appsOf(cask.artifacts)
            .slice(0, 1)
            .map((name) => [`app ${cask.token}`, apps.get(name)] as const)
        );
        const others = (yield* matched).map(
          ({ isOwned, other: { cask, name }, path: where }) =>
            [
              isOwned && cask ? `app ${cask.name}` : `other ${name}`,
              where,
            ] as const
        );
        return Object.fromEntries(
          [...byCask, ...others].flatMap(([id, where]) =>
            where === undefined ? [] : [[id, where] as const]
          )
        );
      });

      const trackedFiles = Effect.gen(function* () {
        const headings = yield* lists.fileHeadings;
        const limits = yield* lists.fileLimits;
        return yield* Effect.forEach(
          yield* lists.trackedFiles,
          Effect.fnUntraced(function* (name) {
            const origin = headings.get(name) ?? "";
            const only = limits.get(name) ?? "";
            const absent: TrackedFile = {
              changedAt: null,
              only,
              origin,
              path: name,
              type: "absent",
            };
            // A file of that name here has nothing to do with the tracked one.
            if (only !== "") {
              return absent;
            }
            return yield* fs.stat(machine.at(name)).pipe(
              Effect.map((info): TrackedFile => {
                const changedAt = Option.getOrNull(
                  Option.map(info.mtime, (at) => at.getTime())
                );
                return info.type === "File"
                  ? { changedAt, only, origin, path: name, type: "file" }
                  : { ...absent, type: "folder" };
              }),
              Effect.orElseSucceed(() => absent)
            );
          })
        );
      });

      const overview = Effect.gen(function* () {
        const [found, info, files, others, bundled, away] = yield* Effect.all(
          [
            sections,
            brewInfo.pipe(
              Effect.orElseSucceed(() => ({ casks: [], formulae: [] }))
            ),
            trackedFiles,
            otherApps.pipe(Effect.orElseSucceed(() => [])),
            skills.bundled,
            awayInfo,
          ],
          { concurrency: "unbounded" }
        );
        const places = new Map(
          bundled.map((one) => [bundledName(one), [one.folder]])
        );
        const facts = new Map<
          string,
          {
            readonly desc: string | null;
            readonly homepage: string | null;
            readonly name?: readonly string[];
          }
        >([
          ...away.casks.map((cask) => [`app ${cask.token}`, cask] as const),
          ...away.formulae.map(
            (formula) => [`tool ${formula.full_name}`, formula] as const
          ),
          ...info.casks.map((cask) => [`app ${cask.token}`, cask] as const),
          ...info.formulae.map(
            (formula) => [`tool ${formula.full_name}`, formula] as const
          ),
        ]);
        const apps = yield* installedApps;
        /** Apps that were deleted by hand, so only Homebrew still lists them. */
        const gone = new Set(
          info.casks
            .filter((cask) => {
              const names = appsOf(cask.artifacts);
              return names.length > 0 && !names.some((name) => apps.has(name));
            })
            .map((cask) => cask.token)
        );
        const here = yield* lists.profiles;
        const used = yield* lists.itemProfiles.pipe(
          Effect.map((all) => [...all.values()]),
          Effect.orElseSucceed((): string[] => [])
        );
        const described = yield* Effect.forEach(found, (one) =>
          Effect.forEach(one.items, (item) => {
            if (item.kind === "skill") {
              return skills
                .describe(places.get(item.name) ?? skills.folders(item.name))
                .pipe(Effect.map((about): Item => ({ ...item, about })));
            }
            const fact = facts.get(`${item.kind} ${item.name}`);
            const isGone = item.kind === "app" && gone.has(item.name);
            return Effect.succeed<Item>({
              ...item,
              about: isGone
                ? "Deleted, but still in Homebrew"
                : (fact?.desc ?? ""),
              homepage: fact?.homepage ?? null,
              keep:
                isGone && item.state === "unlisted"
                  ? "The app is gone. Uninstall makes Homebrew forget it."
                  : item.keep,
              title: fact?.name?.[0] ?? item.name,
            });
          }).pipe(Effect.map((items): Section => ({ ...one, items })))
        );
        return {
          files,
          host: machine.host,
          otherApps: others,
          profiles: {
            all: [...new Set(["private", "work", ...used, ...here])],
            here,
          },
          sections: described,
        } satisfies Overview;
      });

      /** Only what is installed and undecided can be put on a list. */
      const undecided = Effect.fnUntraced(function* (target: ItemKey) {
        const { ignore: ignored } = yield* lists.agents;
        const { installed, wanted } = yield* find(target.kind);
        const { name } = target;
        if (!(name in installed) || name in wanted || name in ignored) {
          return yield* new DotError({
            message: `${name} is no longer waiting for a decision.`,
          });
        }
        const profile = (yield* profilesOf(target.kind)).get(
          profileKey(target.kind, name)
        );
        if (profile !== undefined) {
          return yield* new DotError({
            message: `${name} is on the list for ${profile} already.`,
          });
        }
      });

      const keep = Effect.fn("Inventory.keep")(function* (target: ItemKey) {
        yield* undecided(target);
        const line = yield* keepLine(target.kind, target.name);
        if (typeof line === "string") {
          return yield* new DotError({ message: `${target.name}: ${line}` });
        }
        yield* lists.write(line);
        return line;
      });

      const ignore = Effect.fn("Inventory.ignore")(function* (target: ItemKey) {
        yield* undecided(target);
        const line = agentsLine("ignore", target.name, "");
        yield* lists.write(line);
        return line;
      });

      /** Everything of a kind that is here in any form, also half installed. */
      const present = Effect.fnUntraced(function* (kind: Kind) {
        if (kind === "skill") {
          return new Set([
            ...(yield* skills.shared),
            ...(yield* skills.claude),
          ]);
        }
        if (kind === "mcp") {
          const { claude, codex } = yield* mcpServers;
          return new Set([...Object.keys(claude), ...Object.keys(codex)]);
        }
        return new Set(Object.keys((yield* find(kind)).installed));
      });

      const serverRemovals = Effect.fnUntraced(function* (
        names: readonly string[]
      ) {
        const { claude, codex } = yield* mcpServers;
        return names.flatMap((name): readonly Command[] => [
          ...(name in claude
            ? [["claude", "mcp", "remove", "--scope", "user", name] as const]
            : []),
          ...(name in codex ? [["codex", "mcp", "remove", name] as const] : []),
        ]);
      });

      return Inventory.of({
        appPaths,
        find,
        forget,
        ignore,
        keep,
        otherApps,
        overview,
        present,
        sections,
        serverRemovals,
      });
    })
  );
}
