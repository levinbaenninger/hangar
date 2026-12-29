import { Effect, Schema } from "effect";

import { makeReadData } from "../system/data.ts";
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

/** One line for a list, which must not show the secrets of a server either. */
export const describeServer = ({ args = [], command = "", url }: McpServer) =>
  [url ?? command, ...(url === undefined ? args : [])]
    .map((word, index, all) => maskWord(word, all[index - 1]))
    .join(" ");

/** The MCP servers each agent has. */
export const makeInstalledServers = Effect.map(makeReadData, (readData) => ({
  claude: readData(
    "~/.claude.json",
    Schema.Struct({ mcpServers: McpServers }),
    { mcpServers: {} }
  ).pipe(Effect.map((found) => found.mcpServers)),
  codex: readData(
    "~/.codex/config.toml",
    Schema.Struct({ mcp_servers: McpServers }),
    { mcp_servers: {} }
  ).pipe(Effect.map((found) => found.mcp_servers)),
}));
