import { Context, Effect, FileSystem, Layer, Schema, Semaphore } from "effect";
import { parse } from "smol-toml";

import {
  ListLine,
  Protocol,
  profileTitle,
  shortName,
} from "../../shared/domain.ts";
import type { Kind } from "../../shared/domain.ts";
import { Machine } from "../system/machine.ts";
import { Unreadable } from "../system/unreadable.ts";

const Names = Schema.Record(Schema.String, Schema.String).pipe(
  Schema.withDecodingDefaultKey(Effect.succeed({}))
);

export const McpServer = Schema.Struct({
  args: Schema.optionalKey(Schema.Array(Schema.String)),
  command: Schema.optionalKey(Schema.String),
  env: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  url: Schema.optionalKey(Schema.String),
});
export type McpServer = typeof McpServer.Type;

const McpServers = Schema.Record(Schema.String, McpServer).pipe(
  Schema.withDecodingDefaultKey(Effect.succeed({}))
);

const AgentsToml = Schema.Struct({
  "claude-plugins": Names,
  "codex-skills": Names,
  ignore: Names,
  npm: Names,
  skills: Names,
});
const McpToml = Schema.Struct({ mcp_servers: McpServers });

const ConfigToml = Schema.Struct({
  dotfiles: Schema.Record(
    Schema.String,
    Schema.Union([
      Schema.Struct({
        mode: Schema.optionalKey(Schema.String),
        variants: Schema.optionalKey(
          Schema.Array(Schema.Struct({ os: Schema.optionalKey(Schema.String) }))
        ),
      }),
      Schema.String,
    ])
  ).pipe(Schema.withDecodingDefaultKey(Effect.succeed({}))),
});

/** Machine -> port -> protocol. */
const SharesToml = Schema.Record(
  Schema.String,
  Schema.Record(Schema.String, Protocol)
);

/** A line of shares.toml: `[r2-d2] 5173 = "http"`. */
export const shareLine = (machine: string, port: number, protocol: Protocol) =>
  new ListLine({
    file: "shares.toml",
    line: `[${machine}] ${port} = ${JSON.stringify(protocol)}`,
  });

export type AgentsTable = keyof typeof AgentsToml.Type;

const bare = /^[\w-]+$/u;
const key = (name: string) => (bare.test(name) ? name : JSON.stringify(name));

/** A line of agents.toml, with the table it belongs to in front: `[npm] "t3" = ""`. */
export const agentsLine = (table: AgentsTable, name: string, value: string) =>
  new ListLine({
    file: "agents.toml",
    line: `[${table}] ${key(name)} = ${JSON.stringify(value)}`,
  });

const tableOf = /^\[(?<table>[\w-]+)\] (?<entry>.*)$/su;

/** Puts the entry at the end of its table, so comments and order stay as they are. */
export const insertIntoTable = (text: string, table: string, entry: string) => {
  const lines = text.split("\n");
  const header = lines.indexOf(`[${table}]`);
  if (header === -1) {
    return `${text.trimEnd()}\n\n[${table}]\n${entry}\n`;
  }
  const after = lines.findIndex(
    (line, index) =>
      index > header && (line.trim() === "" || line.startsWith("["))
  );
  lines.splice(after === -1 ? lines.length : after, 0, entry);
  return lines.join("\n");
};

/**
 * Takes out the last line that is exactly this one, in one table or in the
 * whole file. Undefined when there is none.
 */
export const removeLine = (text: string, line: string, table?: string) => {
  const lines = text.split("\n");
  const start = table === undefined ? 0 : lines.indexOf(`[${table}]`) + 1;
  if (table !== undefined && start === 0) {
    return;
  }
  const next = lines.findIndex(
    (other, index) => index >= start && other.startsWith("[")
  );
  const end = table === undefined || next === -1 ? lines.length : next;
  const at = lines.slice(start, end).lastIndexOf(line);
  return at === -1 ? undefined : lines.toSpliced(start + at, 1).join("\n");
};

const brewfileEntry = /^\s*(?<type>brew|cask)\s+["'](?<name>[^"']+)["']/u;

/** Takes out every line that installs this, whatever follows the name. */
export const dropFromBrewfile = (
  text: string,
  type: "brew" | "cask",
  name: string
) =>
  text
    .split("\n")
    .filter((line) => {
      const entry = brewfileEntry.exec(line)?.groups;
      return (
        entry?.type !== type ||
        // Homebrew itself leaves the tap out when it lists casks.
        shortName(entry.name ?? "") !== shortName(name)
      );
    })
    .join("\n");

const profileCall = /profile\?\("(?<profile>[^"]*)"\)/u;

/** `cask zoom` -> `work`, for each line that is not for every machine. */
export const brewfileProfiles = (text: string) =>
  new Map(
    text.split("\n").flatMap((line) => {
      const entry = brewfileEntry.exec(line)?.groups;
      const profile = profileCall.exec(line)?.groups?.profile;
      return entry && profile !== undefined
        ? [[`${entry.type} ${shortName(entry.name ?? "")}`, profile] as const]
        : [];
    })
  );

/** The conditions the Brewfile uses, and what they say about a machine. */
const conditions: readonly (readonly [RegExp, (name: string) => string])[] = [
  [/(?<!unless )OS\.mac\?/u, () => "Mac only"],
  [/unless OS\.mac\?|OS\.linux\?/u, () => "Linux only"],
  [/unless host\?\("(?<name>[^"]*)"\)/u, (name) => `Not on ${name}`],
  [/(?<!unless )host\?\("(?<name>[^"]*)"\)/u, (name) => `Only on ${name}`],
  [profileCall, (name) => `${profileTitle(name)} only`],
];
const describeCondition = (condition: string) =>
  conditions
    .flatMap(([pattern, describe]) => {
      const found = pattern.exec(condition);
      const { name, profile } = found?.groups ?? {};
      return found ? [describe(name ?? profile ?? "")] : [];
    })
    .join(", ") || "Not for every machine";

/** Something only some machines want. */
export interface Limit {
  /** With its tap, as Homebrew wants to hear it. */
  readonly name: string;
  /** Which machines, such as "Mac only". */
  readonly only: string;
}

/** `cask zoom` -> "Mac only", for each line that is not for every machine. */
export const brewfileLimits = (text: string) => {
  const limits = new Map<string, Limit>();
  const blocks: string[] = [];
  for (const line of text.split("\n").map((one) => one.trim())) {
    if (/^(?:if|unless)\s/u.test(line)) {
      blocks.push(line);
    } else if (/^def [^=]+$/u.test(line)) {
      blocks.push("");
    } else if (line === "end") {
      blocks.pop();
    }
    const entry = brewfileEntry.exec(line);
    const { name = "", type = "" } = entry?.groups ?? {};
    const rest = line.slice(entry?.[0].length ?? 0).replace(/\s+#.*$/u, "");
    const condition = [...blocks, rest].join(" ");
    if (entry && /\b(?:if|unless)\s/u.test(condition)) {
      limits.set(`${type} ${shortName(name)}`, {
        name,
        only: describeCondition(condition),
      });
    }
  }
  return limits;
};

const systems: Readonly<Record<string, string>> = {
  linux: "Linux",
  macos: "Mac",
};

/** What the Brewfile needs for a line that ends with `if profile?("work")`. */
const profileMethod = `# A line that ends with \`if profile?("work")\` is only for machines with that
# profile. \`dot profile\` shows and sets the profiles of a machine.
def profile?(name)
  file = File.expand_path("~/.config/dotfiles/profiles")
  File.exist?(file) && File.read(file).split.include?(name)
end
`;

const withProfile = (line: string, profile: string | null) => {
  const [, code = "", comment = ""] =
    /^(?<code>.*?)(?<comment>\s+#.*)?$/u.exec(line) ?? [];
  const call = profileCall.source;
  const plain = code
    .replace(new RegExp(` && ${call}`, "u"), "")
    .replace(new RegExp(` if ${call} && `, "u"), " if ")
    .replace(new RegExp(` if ${call}`, "u"), "");
  if (profile === null) {
    return `${plain}${comment}`;
  }
  const joint = plain.includes(" if ") ? "&&" : "if";
  return `${plain} ${joint} profile?("${profile}")${comment}`;
};

/** Says which profile a line is for. Undefined when there is no such line. */
export const assignInBrewfile = (
  text: string,
  type: "brew" | "cask",
  name: string,
  profile: string | null
) => {
  let isFound = false;
  const next = text
    .split("\n")
    .map((line) => {
      const entry = brewfileEntry.exec(line)?.groups;
      if (
        entry?.type !== type ||
        shortName(entry.name ?? "") !== shortName(name)
      ) {
        return line;
      }
      isFound = true;
      return withProfile(line, profile);
    })
    .join("\n");
  if (!isFound) {
    return;
  }
  return profile === null || next.includes("def profile?")
    ? next
    : `${profileMethod}\n${next}`;
};

/** The comment right above a block of lines says what they are for. */
export const brewfileHeadings = (text: string) => {
  const headings = new Map<string, string>();
  let heading = "";
  for (const line of text.split("\n").map((one) => one.trim())) {
    const entry = brewfileEntry.exec(line)?.groups;
    if (entry) {
      headings.set(`${entry.type} ${shortName(entry.name ?? "")}`, heading);
    } else if (line.startsWith("#")) {
      heading = line.replace(/^#+\s*/u, "").replace(/\s*[(:].*$/u, "");
    } else if (line === "") {
      heading = "";
    }
  }
  return headings;
};

/** The comment above a block of paths in config.toml -> what they are. */
export const configHeadings = (text: string) => {
  const headings = new Map<string, string>();
  let heading = "";
  for (const line of text.split("\n")) {
    const path = /^"(?<path>~\/[^"]+)"\s*=/u.exec(line)?.groups?.path;
    if (path !== undefined) {
      headings.set(path, heading);
    } else if (line.startsWith("#") && heading === "") {
      heading = line.replace(/^#+\s*/u, "").replace(/\s*[.(:].*$/u, "");
    } else if (line === "") {
      heading = "";
    }
  }
  return headings;
};

const keyOf = /^\s*(?:"(?<quoted>[^"]+)"|(?<bare>[\w-]+))\s*=/u;

/** Takes a name out of one table, however its line is aligned or commented. */
export const dropKey = (text: string, table: string, name: string) => {
  let current = "";
  return text
    .split("\n")
    .filter((line) => {
      current = /^\[(?<table>[\w-]+)\]/u.exec(line)?.groups?.table ?? current;
      const found = keyOf.exec(line)?.groups;
      return current !== table || (found?.quoted ?? found?.bare) !== name;
    })
    .join("\n");
};

/** Takes out `[parent.name]` with its own tables and the comment above it. */
export const dropTable = (text: string, parent: string, name: string) => {
  const names = [name, JSON.stringify(name)].map((one) => `[${parent}.${one}`);
  const isOwn = (header: string) =>
    names.some(
      (one) => header.startsWith(`${one}]`) || header.startsWith(`${one}.`)
    );
  const lines = text.split("\n");
  let isDropping = false;
  const left = lines
    .filter((line, index) => {
      // A comment belongs to the header it stands on.
      const next = lines.slice(index).find((one) => !one.startsWith("#")) ?? "";
      if (next.startsWith("[")) {
        isDropping = isOwn(next);
      }
      return !isDropping;
    })
    .join("\n")
    .trimEnd();
  return left === "" ? "" : `${left}\n`;
};

const unreadable = (name: string) => (error: { readonly message: string }) =>
  new Unreadable({ message: `${name}: ${error.message}` });

const toml = <S extends Schema.Constraint>(
  name: string,
  content: string,
  schema: S
): Effect.Effect<S["Type"], Unreadable, S["DecodingServices"]> =>
  Effect.try({
    catch: (cause) => new Unreadable({ message: `${name}: ${String(cause)}` }),
    try: () => parse(content),
  }).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(schema)),
    Effect.catchTag("SchemaError", (error) =>
      Effect.fail(unreadable(name)(error))
    )
  );

/** agents.toml has agents.work.toml beside it, only for machines with that profile. */
const profileFiles = {
  "agents.toml": { folder: "", pattern: /^agents\.(?<profile>[\w-]+)\.toml$/u },
  "agents/mcp.toml": {
    folder: "agents/",
    pattern: /^mcp\.(?<profile>[\w-]+)\.toml$/u,
  },
} as const;
type ProfileFile = keyof typeof profileFiles;

/** The kind of the things each table of agents.toml lists. */
const tableKinds = [
  ["claude-plugins", "plugin"],
  ["codex-skills", "skill"],
  ["npm", "npm"],
  ["skills", "skill"],
] as const;

const merged = <A>(
  all: readonly Readonly<Record<string, A>>[]
): Readonly<Record<string, A>> =>
  Object.fromEntries(all.flatMap((one) => Object.entries(one)));

const sharesHeader = `# Ports that other machines may open through Tailscale, by machine.
# \`dot share PORT\` adds one, \`dot apply\` brings them back.
`;

/** The files in ~/.config/mise that say what should be on this machine. */
export class Lists extends Context.Service<
  Lists,
  {
    readonly brewfile: string;
    /** Every file with MCP servers, also those for other profiles. */
    readonly mcpFiles: Effect.Effect<readonly string[]>;
    readonly agents: Effect.Effect<typeof AgentsToml.Type, Unreadable>;
    readonly mcp: Effect.Effect<
      Readonly<Record<string, McpServer>>,
      Unreadable
    >;
    /** The ports every machine should share. */
    readonly shares: Effect.Effect<typeof SharesToml.Type, Unreadable>;
    /** Paths mise tracks, as they are written in config.toml. */
    readonly trackedFiles: Effect.Effect<readonly string[], Unreadable>;
    readonly write: (line: ListLine) => Effect.Effect<void, Unreadable>;
    readonly undo: (line: ListLine) => Effect.Effect<void, Unreadable>;
    /** Takes something off its list. Fine when it is on none. */
    readonly drop: (
      list: Kind | "ignore",
      name: string
    ) => Effect.Effect<void, Unreadable>;
    /** Path -> the heading it stands under in config.toml. */
    readonly fileHeadings: Effect.Effect<
      ReadonlyMap<string, string>,
      Unreadable
    >;
    /** Says which profile wants an app or tool, or null for every machine. */
    readonly assign: (
      kind: "app" | "tool",
      name: string,
      profile: string | null
    ) => Effect.Effect<void, Unreadable>;
    /** `cask zoom` or `npm t3` -> the only profile that wants it. */
    readonly itemProfiles: Effect.Effect<
      ReadonlyMap<string, string>,
      Unreadable
    >;
    /** `cask zoom` or `npm t3` -> which machines want it, unless all do. */
    readonly limits: Effect.Effect<ReadonlyMap<string, Limit>, Unreadable>;
    /** Path -> which machines have it, for files this one does not get. */
    readonly fileLimits: Effect.Effect<ReadonlyMap<string, string>, Unreadable>;
    /** What this machine is used for. It stays on this machine. */
    readonly profiles: Effect.Effect<readonly string[]>;
    readonly useProfiles: (
      profiles: readonly string[]
    ) => Effect.Effect<void, Unreadable>;
    /** `brew jq` or `cask zed` -> the heading it stands under. */
    readonly headings: Effect.Effect<ReadonlyMap<string, string>, Unreadable>;
  }
>()("dot/cli/Lists") {
  static readonly layer = Layer.effect(
    Lists,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const machine = yield* Machine;
      const file = (name: string) => machine.at(`~/.config/mise/${name}`);
      const oneAtATime = yield* Semaphore.make(1);

      const text = (name: string) =>
        fs.readFileString(file(name)).pipe(
          // Nothing is shared until the first `dot share` writes this file.
          Effect.catchIf(
            (error) =>
              name === "shares.toml" && error.reason._tag === "NotFound",
            () => Effect.succeed(sharesHeader)
          ),
          Effect.mapError(unreadable(name))
        );

      const load = <S extends Schema.Constraint>(name: string, schema: S) =>
        text(name).pipe(
          Effect.flatMap((content) => toml(name, content, schema))
        );

      /** A list, and the ones beside it that are for one profile. */
      const withProfiles = Effect.fnUntraced(function* (name: ProfileFile) {
        const { folder, pattern } = profileFiles[name];
        const names = yield* fs
          .readDirectory(file(folder))
          .pipe(Effect.orElseSucceed((): string[] => []));
        const others = names.toSorted().flatMap((one) => {
          const profile = pattern.exec(one)?.groups?.profile;
          // mise keeps *.local.toml on one machine, so it is no profile.
          return profile === undefined || profile === "local"
            ? []
            : [{ name: `${folder}${one}`, profile }];
        });
        return [{ name, profile: null }, ...others];
      });

      const profileFile = machine.at("~/.config/dotfiles/profiles");
      // Without the file nobody has said yet what this machine is for.
      const profiles = fs.readFileString(profileFile).pipe(
        Effect.map((content) => content.split(/\s+/u).filter(Boolean)),
        Effect.orElseSucceed((): string[] => [])
      );

      /** What a list says for this machine, one entry per file. */
      const loadHere = Effect.fnUntraced(function* <
        S extends Schema.Constraint,
      >(name: ProfileFile, schema: S) {
        const here = yield* profiles;
        const files = yield* withProfiles(name);
        return yield* Effect.forEach(
          files.filter(
            ({ profile }) => profile === null || here.includes(profile)
          ),
          (one) => load(one.name, schema)
        );
      });

      const agents = loadHere("agents.toml", AgentsToml).pipe(
        Effect.map((all): typeof AgentsToml.Type => ({
          "claude-plugins": merged(all.map((one) => one["claude-plugins"])),
          "codex-skills": merged(all.map((one) => one["codex-skills"])),
          ignore: merged(all.map((one) => one.ignore)),
          npm: merged(all.map((one) => one.npm)),
          skills: merged(all.map((one) => one.skills)),
        }))
      );
      const mcp = loadHere("agents/mcp.toml", McpToml).pipe(
        Effect.map((all) => merged(all.map((one) => one.mcp_servers)))
      );

      const itemProfiles = Effect.gen(function* () {
        const found = brewfileProfiles(yield* text("Brewfile"));
        for (const { name, profile } of yield* withProfiles("agents.toml")) {
          if (profile !== null) {
            const tables = yield* load(name, AgentsToml);
            for (const [table, kind] of tableKinds) {
              for (const one of Object.keys(tables[table])) {
                found.set(`${kind} ${one}`, profile);
              }
            }
          }
        }
        for (const { name, profile } of yield* withProfiles(
          "agents/mcp.toml"
        )) {
          if (profile !== null) {
            const { mcp_servers: servers } = yield* load(name, McpToml);
            for (const one of Object.keys(servers)) {
              found.set(`mcp ${one}`, profile);
            }
          }
        }
        return found;
      });

      const limits = Effect.gen(function* () {
        const found = brewfileLimits(yield* text("Brewfile"));
        for (const [entry, profile] of yield* itemProfiles) {
          const name = entry.slice(entry.indexOf(" ") + 1);
          if (!found.has(entry)) {
            found.set(entry, { name, only: `${profileTitle(profile)} only` });
          }
        }
        return found;
      });

      const config = load("config.toml", ConfigToml);
      const fileLimits = config.pipe(
        Effect.map(({ dotfiles }) => {
          const system = machine.isMac ? "macos" : "linux";
          return new Map(
            Object.entries(dotfiles).flatMap(([path, entry]) => {
              const all =
                typeof entry === "object"
                  ? (entry.variants ?? []).flatMap(({ os }) => os ?? [])
                  : [];
              const names = all.map((os) => systems[os] ?? os).join(", ");
              return all.length === 0 || all.includes(system)
                ? []
                : [[path, `${names} only`] as const];
            })
          );
        })
      );

      const edit = (
        name: string,
        change: (text: string) => Effect.Effect<string, Unreadable>
      ) =>
        text(name).pipe(
          Effect.flatMap(change),
          Effect.flatMap((content) =>
            fs
              .writeFileString(file(name), content)
              .pipe(Effect.mapError(unreadable(name)))
          ),
          oneAtATime.withPermits(1)
        );

      const write = Effect.fn("Lists.write")((entry: ListLine) =>
        edit(entry.file, (content) => {
          const parts = tableOf.exec(entry.line)?.groups;
          if (entry.file === "Brewfile" || !parts) {
            return Effect.succeed(`${content.trimEnd()}\n${entry.line}\n`);
          }
          const next = insertIntoTable(
            content,
            parts.table ?? "",
            parts.entry ?? ""
          );
          // A list that no longer parses would hide everything on it.
          const schema: Schema.Codec<unknown, unknown> =
            entry.file === "agents.toml" ? AgentsToml : SharesToml;
          return toml(entry.file, next, schema).pipe(Effect.as(next));
        })
      );

      const undo = Effect.fn("Lists.undo")((entry: ListLine) =>
        edit(entry.file, (content) => {
          const parts =
            entry.file === "Brewfile"
              ? undefined
              : tableOf.exec(entry.line)?.groups;
          const line = parts?.entry ?? entry.line;
          const next = removeLine(content, line, parts?.table);
          return next === undefined
            ? Effect.fail(
                new Unreadable({
                  message: `${entry.file} no longer has the line ${line}`,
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
        for (const { name } of yield* withProfiles(list)) {
          const before = yield* text(name);
          if (change(before) !== before) {
            yield* edit(name, (content) => {
              const next = change(content);
              return toml(name, next, schema).pipe(Effect.as(next));
            });
          }
        }
      });

      const dropFromAgents = (tables: readonly AgentsTable[], name: string) =>
        editEach("agents.toml", AgentsToml, (content) => {
          let next = content;
          for (const table of tables) {
            next = dropKey(next, table, name);
          }
          return next;
        });

      const drop = Effect.fn("Lists.drop")((
        list: Kind | "ignore",
        name: string
      ) => {
        switch (list) {
          case "app": {
            return edit("Brewfile", (content) =>
              Effect.succeed(dropFromBrewfile(content, "cask", name))
            );
          }
          case "tool": {
            return edit("Brewfile", (content) =>
              Effect.succeed(dropFromBrewfile(content, "brew", name))
            );
          }
          case "skill": {
            return dropFromAgents(["skills", "codex-skills"], name);
          }
          case "plugin": {
            return dropFromAgents(["claude-plugins"], name);
          }
          case "npm":
          case "ignore": {
            return dropFromAgents([list], name);
          }
          case "mcp": {
            return editEach("agents/mcp.toml", McpToml, (content) =>
              content.includes("[mcp_servers.")
                ? dropTable(content, "mcp_servers", name)
                : content
            );
          }
          default: {
            return list satisfies never;
          }
        }
      });

      const assign = Effect.fn("Lists.assign")(
        (kind: "app" | "tool", name: string, profile: string | null) =>
          edit("Brewfile", (content) => {
            const type = kind === "app" ? "cask" : "brew";
            const next = assignInBrewfile(content, type, name, profile);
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
        drop,
        fileLimits,
        fileHeadings: text("config.toml").pipe(Effect.map(configHeadings)),
        headings: text("Brewfile").pipe(Effect.map(brewfileHeadings)),
        itemProfiles,
        limits,
        mcp,
        mcpFiles: withProfiles("agents/mcp.toml").pipe(
          Effect.map((all) => all.map(({ name }) => `~/.config/mise/${name}`))
        ),
        profiles,
        shares: load("shares.toml", SharesToml),
        trackedFiles: config.pipe(
          Effect.map(({ dotfiles }) =>
            Object.entries(dotfiles)
              .filter(
                ([, entry]) =>
                  typeof entry === "object" && entry.mode === "track"
              )
              .map(([path]) => path)
              .toSorted()
          )
        ),
        undo,
        useProfiles,
        write,
      });
    })
  );
}
