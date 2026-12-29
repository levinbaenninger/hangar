import { isDeepStrictEqual } from "node:util";

import { Effect, FileSystem, Option, Schema } from "effect";

import { makeReadData } from "../system/data.ts";
import { isThere } from "../system/files.ts";
import { Machine } from "../system/machine.ts";
import { Shell } from "../system/shell.ts";
import { maskWord } from "./secrets.ts";

/** An MCP server, as the list and both agents write it down. */
export const McpServer = Schema.Struct({
  args: Schema.optionalKey(Schema.Array(Schema.String)),
  command: Schema.optionalKey(Schema.String),
  env: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  url: Schema.optionalKey(Schema.String),
});
export type McpServer = typeof McpServer.Type;

export const McpServers = Schema.Record(Schema.String, McpServer).pipe(
  Schema.withDecodingDefaultKey(Effect.succeed({}))
);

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

/** What `codex mcp add NAME` needs to hear about it. */
export const codexFlags = ({
  args = [],
  command = "",
  env = {},
  url,
}: McpServer) =>
  url === undefined
    ? [
        ...Object.entries(env).flatMap(([name, value]) => [
          "--env",
          `${name}=${value}`,
        ]),
        "--",
        command,
        ...args,
      ]
    : ["--url", url];

/** One line for a list, which must not show the secrets of a server either. */
export const describeServer = ({ args = [], command = "", url }: McpServer) =>
  [url ?? command, ...(url === undefined ? args : [])]
    .map((word, index, all) => maskWord(word, all[index - 1]))
    .join(" ");

/** Whether Claude Code has it, just as the list says. */
export const isInClaude = (wanted: McpServer, have: McpServer | undefined) =>
  have !== undefined &&
  isDeepStrictEqual(claudeServer(have), claudeServer(wanted));

/** The same for Codex, which may know more about it than the list says. */
export const isInCodex = (wanted: McpServer, have: McpServer | undefined) => {
  const here: Readonly<Record<string, unknown>> = { ...have };
  return Object.entries(wanted).every(([field, value]) =>
    isDeepStrictEqual(here[field], value)
  );
};

const codexConfig = "~/.codex/config.toml";

/** The MCP servers each agent has. */
export const makeInstalledServers = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const machine = yield* Machine;
  const readData = yield* makeReadData;
  const shell = yield* Shell;
  return {
    claude: readData(
      "~/.claude.json",
      Schema.Struct({ mcpServers: McpServers }),
      { mcpServers: {} }
    ).pipe(Effect.map((found) => found.mcpServers)),
    codex: readData(codexConfig, Schema.Struct({ mcp_servers: McpServers }), {
      mcp_servers: {},
    }).pipe(Effect.map((found) => found.mcp_servers)),
    /** Nobody has to use Codex. Claude Code comes with `hangar apply`. */
    usesCodex: Effect.all([
      shell.which("codex"),
      isThere(fs, machine.at(codexConfig)),
    ]).pipe(
      Effect.map(([program, hasConfig]) => Option.isSome(program) || hasConfig)
    ),
  };
});
