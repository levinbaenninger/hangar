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
import { parse } from "smol-toml";

import type {
  Item,
  ItemKey,
  ItemState,
  Kind,
  Overview,
  Section,
  TrackedFile,
} from "../shared/domain.ts";
import { ListLine } from "../shared/domain.ts";
import { DotError } from "../shared/rpc.ts";
import { McpServer as McpServerSchema, Lists, agentsLine } from "./lists.ts";
import type { McpServer } from "./lists.ts";
import { Machine } from "./machine.ts";
import { Shell, Unreadable } from "./shell.ts";

type Notes = Readonly<Record<string, string>>;

/** What a kind should have and what it has: name -> note. */
interface Found {
  readonly wanted: Notes;
  readonly installed: Notes;
}

const kinds: readonly Kind[] = ["app", "tool", "skill", "plugin", "mcp", "npm"];

const Loose = Schema.Record(Schema.String, Schema.Unknown);
const SkillLock = Schema.Struct({
  skills: Schema.Record(
    Schema.String,
    Schema.Struct({ source: Schema.optionalKey(Schema.String) })
  ),
});
const Plugins = Schema.Struct({ plugins: Loose });
const Marketplaces = Schema.Record(
  Schema.String,
  Schema.Struct({
    source: Schema.Struct({
      repo: Schema.optionalKey(Schema.String),
      url: Schema.optionalKey(Schema.String),
    }),
  })
);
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
const Named = Schema.Union([
  Schema.String,
  Schema.Struct({ target: Schema.String }),
]);
const BrewInfo = Schema.Struct({
  casks: Schema.Array(
    Schema.Struct({
      artifacts: Schema.Array(
        Schema.Struct({ app: Schema.optionalKey(Schema.Array(Named)) })
      ),
      desc: Schema.NullOr(Schema.String),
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

/** `opentunnel` for `anomalyco/tap/opentunnel`. */
export const shortName = (formula: string) =>
  formula.slice(formula.lastIndexOf("/") + 1);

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

const describeServer = (server: McpServer) =>
  server.url ?? [server.command ?? "", ...(server.args ?? [])].join(" ");

const serverNotes = (
  servers: readonly (readonly [string, McpServer])[]
): Notes =>
  Object.fromEntries(
    servers.map(([name, server]) => [name, describeServer(server)])
  );

/** The `description` of a SKILL.md, which is YAML but only ever one line here. */
export const skillDescription = (markdown: string) => {
  const line =
    /^description:\s*(?<text>.+)$/mu.exec(markdown)?.groups?.text?.trim() ?? "";
  if (/^[>|]/u.test(line)) {
    return "";
  }
  return line.replace(/^(?<quote>["'])(?<inner>.*)\k<quote>$/u, "$<inner>");
};

const uninstallCommand = (
  kind: Kind,
  name: string,
  source: string
): string | null => {
  switch (kind) {
    case "app": {
      return `brew uninstall --cask ${name}`;
    }
    case "tool": {
      return `brew uninstall ${name}`;
    }
    case "skill": {
      // Without a source another app put it there, and would put it back.
      return source ? `npx skills remove ${name} --global` : null;
    }
    case "plugin": {
      return `claude plugin uninstall ${name}`;
    }
    case "mcp": {
      return `claude mcp remove --scope user ${name}`;
    }
    case "npm": {
      return `vp remove -g ${name}`;
    }
    default: {
      return kind satisfies never;
    }
  }
};

const stateOf = (
  name: string,
  known: Found & { readonly ignored: Notes }
): ItemState => {
  if (name in known.wanted) {
    return name in known.installed ? "listed" : "missing";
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
  }
>()("dot/cli/Inventory") {
  static readonly layer = Layer.effect(
    Inventory,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const lists = yield* Lists;
      const machine = yield* Machine;
      const shell = yield* Shell;

      const exists = (file: string) =>
        fs.exists(file).pipe(Effect.orElseSucceed(() => false));

      /** Reads a file that may not be there yet, such as on a new machine. */
      const file = Effect.fnUntraced(function* <S extends Schema.Constraint>(
        name: string,
        schema: S,
        empty: S["Type"]
      ) {
        const full = machine.at(name);
        if (!(yield* exists(full))) {
          return empty;
        }
        const failed = (error: { readonly message: string }) =>
          new Unreadable({ message: `${name}: ${error.message}` });
        const text = yield* fs
          .readFileString(full)
          .pipe(Effect.mapError(failed));
        const data = yield* Effect.try({
          catch: (cause) => failed({ message: String(cause) }),
          try: (): unknown =>
            name.endsWith(".toml") ? parse(text) : JSON.parse(text),
        });
        return yield* Schema.decodeUnknownEffect(schema)(data).pipe(
          Effect.mapError(failed)
        );
      });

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
      const brewInfo = yield* shell
        .read("brew", "info", "--json=v2", "--installed")
        .pipe(
          Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(BrewInfo))),
          Effect.catchTag("SchemaError", (error) =>
            Effect.fail(
              new Unreadable({ message: `brew info: ${error.message}` })
            )
          ),
          Effect.cachedWithTTL("30 seconds")
        );

      const skillSources = file("~/.agents/.skill-lock.json", SkillLock, {
        skills: {},
      }).pipe(
        Effect.map((lock): Notes =>
          Object.fromEntries(
            Object.entries(lock.skills).map(([name, entry]) => [
              name,
              entry.source ?? "",
            ])
          )
        )
      );

      const skillFolders = [
        machine.at("~/.agents/skills"),
        machine.at("~/.claude/skills"),
      ] as const;
      const skillNames = Effect.fnUntraced(function* (folder: string) {
        const names = yield* fs
          .readDirectory(folder)
          .pipe(Effect.orElseSucceed(() => []));
        return yield* Effect.filter(
          names,
          (name) => exists(path.join(folder, name, "SKILL.md")),
          {
            concurrency: "unbounded",
          }
        );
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
        const [shared, claude, sources] = yield* Effect.all([
          skillNames(skillFolders[0]),
          skillNames(skillFolders[1]),
          skillSources,
        ]);
        const linked = new Set(claude);
        const found = [...new Set([...shared, ...claude])].filter(
          // Listed for Claude too, so its link has to be there.
          (name) => !(name in agents.skills) || linked.has(name)
        );
        const codexOnly = Object.entries(agents["codex-skills"]).map(
          ([name, source]) => [name, `${source}, Codex only`] as const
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
        const found = yield* file(
          "~/.claude/plugins/installed_plugins.json",
          Plugins,
          { plugins: {} }
        );
        return {
          installed: blank(Object.keys(found.plugins)),
          wanted: agents["claude-plugins"],
        };
      });

      const mcp = Effect.gen(function* () {
        const wanted = yield* lists.mcp;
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
            return new ListLine({
              file: "Brewfile",
              line: `cask "${name}" if OS.mac?`,
            });
          }
          case "tool": {
            return new ListLine({ file: "Brewfile", line: `brew "${name}"` });
          }
          case "skill": {
            const source = (yield* skillSources)[name] ?? "";
            return source
              ? agentsLine("skills", name, source)
              : "Another app installed this skill, so dot can't install it on a new machine. Ignore it instead.";
          }
          case "plugin": {
            const market = name.split("@").at(-1) ?? "";
            const known = yield* file(
              "~/.claude/plugins/known_marketplaces.json",
              Marketplaces,
              {}
            );
            const source = known[market]?.source;
            return agentsLine(
              "claude-plugins",
              name,
              source?.repo ?? source?.url ?? market
            );
          }
          case "npm": {
            return agentsLine("npm", name, "");
          }
          case "mcp": {
            return "Copy this server into agents/mcp.toml to have it everywhere, or ignore it.";
          }
          default: {
            return kind satisfies never;
          }
        }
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
        const names = [
          ...new Set([...Object.keys(wanted), ...Object.keys(installed)]),
        ].toSorted(byName);
        const items = yield* Effect.forEach(
          names,
          Effect.fnUntraced(function* (name) {
            const state = stateOf(name, { ignored, installed, wanted });
            const source = installed[name] ?? "";
            return {
              about: "",
              homepage: null,
              keep: yield* keepLine(kind, name),
              kind,
              name,
              note:
                state === "ignored"
                  ? (ignored[name] ?? "")
                  : (wanted[name] ?? "") || source,
              state,
              title: name,
              uninstall:
                state === "missing"
                  ? null
                  : uninstallCommand(kind, name, source),
            } satisfies Item;
          })
        );
        return { error: null, items, kind } satisfies Section;
      });

      const sections = Effect.gen(function* () {
        const { ignore: ignored } = yield* lists.agents;
        return yield* Effect.forEach(kinds, (kind) => section(kind, ignored), {
          concurrency: "unbounded",
        });
      });

      const caskApps = (cask: (typeof BrewInfo.Type)["casks"][number]) =>
        cask.artifacts
          .flatMap((artifact) => artifact.app ?? [])
          .map((name) => (typeof name === "string" ? name : name.target))
          .map((name) => path.basename(name));

      /** App name -> its path, wherever it is installed. */
      const installedApps = Effect.gen(function* () {
        const folders = machine.isMac
          ? [machine.at("~/Applications"), "/Applications"]
          : [];
        const found = yield* Effect.forEach(folders, (folder) =>
          fs.readDirectory(folder).pipe(
            Effect.orElseSucceed(() => []),
            Effect.map((names) =>
              names
                .filter((name) => name.endsWith(".app"))
                .map((name) => [name, path.join(folder, name)] as const)
            )
          )
        );
        return new Map(found.flat());
      });

      const otherApps = Effect.fnUntraced(function* (
        info: typeof BrewInfo.Type
      ) {
        const known = new Set(["Safari.app", ...info.casks.flatMap(caskApps)]);
        return [...(yield* installedApps).keys()]
          .filter((name) => !known.has(name))
          .map((name) => name.slice(0, -4))
          .toSorted(byName);
      });

      const appPaths = Effect.gen(function* () {
        const info = yield* brewInfo;
        const apps = yield* installedApps;
        const byCask = info.casks.flatMap((cask) =>
          caskApps(cask)
            .slice(0, 1)
            .map((name) => [`app ${cask.token}`, apps.get(name)] as const)
        );
        const others = (yield* otherApps(info)).map(
          (name) => [`other ${name}`, apps.get(`${name}.app`)] as const
        );
        return Object.fromEntries(
          [...byCask, ...others].flatMap(([id, where]) =>
            where === undefined ? [] : [[id, where] as const]
          )
        );
      });

      const trackedFiles = lists.trackedFiles.pipe(
        Effect.flatMap(
          Effect.forEach((name) =>
            fs.stat(machine.at(name)).pipe(
              Effect.map((info): TrackedFile => {
                const changedAt = Option.getOrNull(
                  Option.map(info.mtime, (at) => at.getTime())
                );
                return info.type === "File"
                  ? { changedAt, path: name, type: "file" }
                  : { changedAt: null, path: name, type: "folder" };
              }),
              Effect.orElseSucceed((): TrackedFile => ({
                changedAt: null,
                path: name,
                type: "absent",
              }))
            )
          )
        )
      );

      const describeSkill = (name: string) =>
        Effect.firstSuccessOf(
          skillFolders.map((folder) =>
            fs.readFileString(path.join(folder, name, "SKILL.md"))
          )
        ).pipe(
          Effect.map(skillDescription),
          Effect.orElseSucceed(() => "")
        );

      const overview = Effect.gen(function* () {
        const [found, info, files] = yield* Effect.all(
          [sections, Effect.option(brewInfo), trackedFiles],
          { concurrency: "unbounded" }
        );
        const { casks, formulae } = Option.getOrElse(info, () => ({
          casks: [],
          formulae: [],
        }));
        const facts = new Map<
          string,
          {
            readonly desc: string | null;
            readonly homepage: string | null;
            readonly name?: readonly string[];
          }
        >([
          ...casks.map((cask) => [`app ${cask.token}`, cask] as const),
          ...formulae.map(
            (formula) => [`tool ${formula.full_name}`, formula] as const
          ),
        ]);
        const apps = yield* installedApps;
        /** Apps that were deleted by hand, so only Homebrew still lists them. */
        const gone = new Set(
          casks
            .filter((cask) => {
              const names = caskApps(cask);
              return names.length > 0 && !names.some((name) => apps.has(name));
            })
            .map((cask) => cask.token)
        );
        const described = yield* Effect.forEach(found, (one) =>
          Effect.forEach(one.items, (item) => {
            if (item.kind === "skill") {
              return describeSkill(item.name).pipe(
                Effect.map((about): Item => ({ ...item, about }))
              );
            }
            const fact = facts.get(`${item.kind} ${item.name}`);
            const isGone = item.kind === "app" && gone.has(item.name);
            return Effect.succeed<Item>({
              ...item,
              about: isGone
                ? "The app was deleted, but Homebrew still lists it"
                : (fact?.desc ?? ""),
              homepage: fact?.homepage ?? null,
              keep:
                isGone && item.state === "unlisted"
                  ? "There is no app left to keep. The command below makes Homebrew forget it."
                  : item.keep,
              title: fact?.name?.[0] ?? item.name,
            });
          }).pipe(Effect.map((items): Section => ({ ...one, items })))
        );
        return {
          files,
          host: machine.host,
          otherApps: Option.isSome(info) ? yield* otherApps(info.value) : [],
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

      return Inventory.of({ appPaths, find, ignore, keep, overview, sections });
    })
  );
}
