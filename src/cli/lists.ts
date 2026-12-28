import { Context, Effect, FileSystem, Layer, Schema, Semaphore } from "effect";
import { parse } from "smol-toml";

import { ListLine, Protocol } from "../shared/domain.ts";
import { Machine } from "./machine.ts";
import { Unreadable } from "./shell.ts";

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
      Schema.Struct({ mode: Schema.optionalKey(Schema.String) }),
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

const sharesHeader = `# Ports that other machines may open through Tailscale, by machine.
# \`dot share PORT\` adds one, \`dot apply\` brings them back.
`;

/** The files in ~/.config/mise that say what should be on this machine. */
export class Lists extends Context.Service<
  Lists,
  {
    readonly brewfile: string;
    readonly mcpFile: string;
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

      const edit = (
        name: ListLine["file"],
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

      return Lists.of({
        agents: load("agents.toml", AgentsToml),
        brewfile: file("Brewfile"),
        mcp: load("agents/mcp.toml", McpToml).pipe(
          Effect.map((all) => all.mcp_servers)
        ),
        mcpFile: file("agents/mcp.toml"),
        shares: load("shares.toml", SharesToml),
        trackedFiles: load("config.toml", ConfigToml).pipe(
          Effect.map((config) =>
            Object.entries(config.dotfiles)
              .filter(
                ([, entry]) =>
                  typeof entry === "object" && entry.mode === "track"
              )
              .map(([path]) => path)
              .toSorted()
          )
        ),
        undo,
        write,
      });
    })
  );
}
