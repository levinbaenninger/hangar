import { Context, Effect, FileSystem, Layer, Schema, Semaphore } from "effect";

import { Protocol, profileTitle } from "../../shared/domain.ts";
import type { Kind, ListLine } from "../../shared/domain.ts";
import { McpServers } from "../agents/servers.ts";
import type { McpServer } from "../agents/servers.ts";
import { parseFile } from "../system/data.ts";
import { namesIn } from "../system/files.ts";
import { Machine } from "../system/machine.ts";
import { Unreadable, unreadable } from "../system/unreadable.ts";
import {
  assignInBrewfile,
  dropFromBrewfile,
  parseBrewfile,
} from "./brewfile.ts";
import type { BrewfileEntry, BrewfileKind } from "./brewfile.ts";
import { ConfigToml, trackedPaths } from "./config.ts";
import type { TrackedPath } from "./config.ts";
import { byListedId } from "./limits.ts";
import type { Limit } from "./limits.ts";
import {
  dropKey,
  dropTable,
  insertIntoTable,
  removeLine,
  splitLine,
} from "./toml.ts";
import type { AgentsTable } from "./toml.ts";

const Names = Schema.Record(Schema.String, Schema.String).pipe(
  Schema.withDecodingDefaultKey(Effect.succeed({}))
);
const AgentsToml = Schema.Struct({
  "claude-plugins": Names,
  "codex-skills": Names,
  ignore: Names,
  npm: Names,
  "plugin-folders": Names,
  skills: Names,
} satisfies Record<AgentsTable, typeof Names>);
const McpToml = Schema.Struct({ mcp_servers: McpServers });

/** Machine -> port -> protocol. */
const SharesToml = Schema.Record(
  Schema.String,
  Schema.Record(Schema.String, Protocol)
);

/** What the tables of agents.toml list, apart from what to ignore. */
const agentsTables = [
  ["claude-plugins", "plugin"],
  ["codex-skills", "skill"],
  ["npm", "npm"],
  ["skills", "skill"],
] as const satisfies readonly (readonly [AgentsTable, Kind])[];

/** Lists that can have one beside them for a profile, such as agents.work.toml. */
const profileFiles = {
  "agents.toml": { folder: "", pattern: /^agents\.(?<profile>[\w-]+)\.toml$/u },
  "agents/mcp.toml": {
    folder: "agents/",
    pattern: /^mcp\.(?<profile>[\w-]+)\.toml$/u,
  },
} as const;
type ProfileFile = keyof typeof profileFiles;

const merged = <A>(
  all: readonly Readonly<Record<string, A>>[]
): Readonly<Record<string, A>> =>
  Object.fromEntries(all.flatMap((one) => Object.entries(one)));

const sharesHeader = `# Ports that other machines may open through Tailscale, by machine.
# \`hangar share PORT\` adds one, \`hangar apply\` brings them back.
`;

/** The files in ~/.config/mise that say what should be on this machine. */
export class Lists extends Context.Service<
  Lists,
  {
    /** The path of the Brewfile, for `brew bundle`. */
    readonly brewfile: string;
    /** Every app and tool, also what is for other machines only. */
    readonly brewfileEntries: Effect.Effect<
      readonly BrewfileEntry[],
      Unreadable
    >;
    readonly agents: Effect.Effect<typeof AgentsToml.Type, Unreadable>;
    readonly mcp: Effect.Effect<
      Readonly<Record<string, McpServer>>,
      Unreadable
    >;
    /** Every file with MCP servers, also those for other profiles. */
    readonly mcpFiles: Effect.Effect<readonly string[]>;
    /** The ports every machine should share. */
    readonly shares: Effect.Effect<typeof SharesToml.Type, Unreadable>;
    readonly trackedFiles: Effect.Effect<readonly TrackedPath[], Unreadable>;
    /** What only some machines want, by its `listedId`. */
    readonly limits: Effect.Effect<ReadonlyMap<string, Limit>, Unreadable>;
    readonly write: (line: ListLine) => Effect.Effect<void, Unreadable>;
    readonly undo: (line: ListLine) => Effect.Effect<void, Unreadable>;
    /** Takes something off its list. Fine when it is on none. */
    readonly drop: (
      list: Kind | "ignore",
      name: string
    ) => Effect.Effect<void, Unreadable>;
    /** Says which profile wants an app or tool, or null for every machine. */
    readonly assign: (
      kind: BrewfileKind,
      name: string,
      profile: string | null
    ) => Effect.Effect<void, Unreadable>;
    /** What this machine is used for. It stays on this machine. */
    readonly profiles: Effect.Effect<readonly string[]>;
    readonly useProfiles: (
      profiles: readonly string[]
    ) => Effect.Effect<void, Unreadable>;
  }
>()("hangar/cli/Lists") {
  static readonly layer = Layer.effect(
    Lists,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const machine = yield* Machine;
      const file = (name: string) => machine.at(`~/.config/mise/${name}`);
      const oneAtATime = yield* Semaphore.make(1);

      const text = (name: string) =>
        fs.readFileString(file(name)).pipe(
          // Each list is optional. The first entry creates it.
          Effect.catchIf(
            (error) => error.reason._tag === "NotFound",
            () => Effect.succeed(name === "shares.toml" ? sharesHeader : "")
          ),
          Effect.mapError(unreadable(name))
        );

      const load = <S extends Schema.Constraint>(name: string, schema: S) =>
        text(name).pipe(
          Effect.flatMap((content) => parseFile(name, content, schema))
        );

      /** The files beside a list that are for one profile. */
      const beside = Effect.fnUntraced(function* (list: ProfileFile) {
        const { folder, pattern } = profileFiles[list];
        const names = yield* namesIn(fs, file(folder));
        return names.toSorted().flatMap((name) => {
          const profile = pattern.exec(name)?.groups?.profile;
          // mise keeps *.local.toml on one machine, so it is no profile.
          return profile === undefined || profile === "local"
            ? []
            : [{ name: `${folder}${name}`, profile }];
        });
      });
      const withProfiles = (list: ProfileFile) =>
        beside(list).pipe(
          Effect.map((others) => [list, ...others.map(({ name }) => name)])
        );

      const profileFile = machine.at("~/.config/dotfiles/profiles");
      // Without the file nobody has said yet what this machine is for.
      const profiles = fs.readFileString(profileFile).pipe(
        Effect.map((content) => content.split(/\s+/u).filter(Boolean)),
        Effect.orElseSucceed((): string[] => [])
      );

      /** What a list says for this machine, one entry per file. */
      const loadHere = Effect.fnUntraced(function* <
        S extends Schema.Constraint,
      >(list: ProfileFile, schema: S) {
        const here = yield* profiles;
        const others = (yield* beside(list)).filter(({ profile }) =>
          here.includes(profile)
        );
        return yield* Effect.forEach(
          [list, ...others.map(({ name }) => name)],
          (name) => load(name, schema)
        );
      });

      const agents = loadHere("agents.toml", AgentsToml).pipe(
        Effect.map((all): typeof AgentsToml.Type => ({
          "claude-plugins": merged(all.map((one) => one["claude-plugins"])),
          "codex-skills": merged(all.map((one) => one["codex-skills"])),
          ignore: merged(all.map((one) => one.ignore)),
          npm: merged(all.map((one) => one.npm)),
          "plugin-folders": merged(all.map((one) => one["plugin-folders"])),
          skills: merged(all.map((one) => one.skills)),
        }))
      );
      const mcp = loadHere("agents/mcp.toml", McpToml).pipe(
        Effect.map((all) => merged(all.map((one) => one.mcp_servers)))
      );

      const brewfileEntries = text("Brewfile").pipe(Effect.map(parseBrewfile));

      const limits = Effect.gen(function* () {
        const found: Limit[] = (yield* brewfileEntries).filter(
          ({ only }) => only !== ""
        );
        const add = (kind: Kind, names: object, profile: string) => {
          const only = `${profileTitle(profile)} only`;
          for (const name of Object.keys(names)) {
            found.push({ kind, name, only, profile });
          }
        };
        for (const { name, profile } of yield* beside("agents.toml")) {
          const tables = yield* load(name, AgentsToml);
          for (const [table, kind] of agentsTables) {
            add(kind, tables[table], profile);
          }
        }
        for (const { name, profile } of yield* beside("agents/mcp.toml")) {
          add("mcp", (yield* load(name, McpToml)).mcp_servers, profile);
        }
        return byListedId(found);
      });

      const trackedFiles = Effect.gen(function* () {
        const content = yield* text("config.toml");
        const config = yield* parseFile("config.toml", content, ConfigToml);
        return trackedPaths(content, config, machine.isMac ? "macos" : "linux");
      });

      const edit = (
        name: string,
        change: (text: string) => Effect.Effect<string, Unreadable>
      ) =>
        Effect.gen(function* () {
          const before = yield* text(name);
          const after = yield* change(before);
          if (after !== before) {
            const content = before === "" ? after.trimStart() : after;
            yield* fs
              .makeDirectory(file(""), { recursive: true })
              .pipe(
                Effect.andThen(fs.writeFileString(file(name), content)),
                Effect.mapError(unreadable(name))
              );
          }
        }).pipe(oneAtATime.withPermits(1));

      const write = Effect.fn("Lists.write")((line: ListLine) =>
        edit(line.file, (content) => {
          const { entry, table } = splitLine(line);
          if (table === undefined) {
            return Effect.succeed(`${content.trimEnd()}\n${entry}\n`);
          }
          const next = insertIntoTable(content, table, entry);
          // A list that no longer parses would hide everything on it.
          const schema: Schema.Codec<unknown, unknown> =
            line.file === "agents.toml" ? AgentsToml : SharesToml;
          return parseFile(line.file, next, schema).pipe(Effect.as(next));
        })
      );

      const undo = Effect.fn("Lists.undo")((line: ListLine) =>
        edit(line.file, (content) => {
          const { entry, table } = splitLine(line);
          const next = removeLine(content, entry, table);
          return next === undefined
            ? Effect.fail(
                new Unreadable({
                  message: `${line.file} no longer has the line ${entry}`,
                })
              )
            : Effect.succeed(next);
        })
      );

      /** Changes a list and those of the profiles, as far as each is concerned. */
      const editEach = Effect.fnUntraced(function* (
        list: ProfileFile,
        schema: Schema.Codec<unknown, unknown>,
        change: (text: string) => string
      ) {
        for (const name of yield* withProfiles(list)) {
          yield* edit(name, (content) => {
            const next = change(content);
            return next === content
              ? Effect.succeed(content)
              : parseFile(name, next, schema).pipe(Effect.as(next));
          });
        }
      });

      const drop = Effect.fn("Lists.drop")((
        list: Kind | "ignore",
        name: string
      ) => {
        if (list === "app" || list === "tool") {
          return edit("Brewfile", (content) =>
            Effect.succeed(dropFromBrewfile(content, list, name))
          );
        }
        if (list === "mcp") {
          return editEach("agents/mcp.toml", McpToml, (content) =>
            content.includes("[mcp_servers.")
              ? dropTable(content, "mcp_servers", name)
              : content
          );
        }
        return editEach("agents.toml", AgentsToml, (content) => {
          let next = content;
          for (const [table, kind] of [...agentsTables, ["ignore", "ignore"]]) {
            if (kind === list) {
              next = dropKey(next, table, name);
            }
          }
          return next;
        });
      });

      const assign = Effect.fn("Lists.assign")(
        (kind: BrewfileKind, name: string, profile: string | null) =>
          edit("Brewfile", (content) => {
            const next = assignInBrewfile(content, kind, name, profile);
            return next === undefined
              ? Effect.fail(
                  new Unreadable({
                    message: `${name} is not in the Brewfile. Add it first.`,
                  })
                )
              : Effect.succeed(next);
          })
      );

      const useProfiles = Effect.fn("Lists.useProfiles")(
        (names: readonly string[]) =>
          fs
            .makeDirectory(machine.at("~/.config/dotfiles"), {
              recursive: true,
            })
            .pipe(
              Effect.andThen(
                fs.writeFileString(
                  profileFile,
                  names.map((name) => `${name}\n`).join("")
                )
              ),
              Effect.mapError(unreadable("profiles"))
            )
      );

      return Lists.of({
        agents,
        assign,
        brewfile: file("Brewfile"),
        brewfileEntries,
        drop,
        limits,
        mcp,
        mcpFiles: withProfiles("agents/mcp.toml").pipe(
          Effect.map((all) => all.map((name) => `~/.config/mise/${name}`))
        ),
        profiles,
        shares: load("shares.toml", SharesToml),
        trackedFiles,
        undo,
        useProfiles,
        write,
      });
    })
  );
}
