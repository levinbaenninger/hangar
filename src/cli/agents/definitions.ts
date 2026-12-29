import { Effect, Schema } from "effect";
import { stringify } from "smol-toml";

import { Lists } from "../lists/lists.ts";
import { makeReadData } from "../system/data.ts";
import { mask } from "./secrets.ts";

const Servers = Schema.optionalKey(
  Schema.Record(Schema.String, Schema.Unknown)
);

/** Every file an MCP server can be set up in, with what it says there. */
export const makeDefinitions = Effect.gen(function* () {
  const lists = yield* Lists;
  const readData = yield* makeReadData;
  const toml = (path: string) =>
    readData(path, Schema.Struct({ mcp_servers: Servers }), {}).pipe(
      Effect.map(({ mcp_servers: servers = {} }) => ({
        path,
        servers,
        show: (name: string, server: unknown) =>
          stringify({ mcp_servers: { [name]: server } }),
      }))
    );
  const json = (path: string) =>
    readData(path, Schema.Struct({ mcpServers: Servers }), {}).pipe(
      Effect.map(({ mcpServers: servers = {} }) => ({
        path,
        servers,
        show: (name: string, server: unknown) =>
          `${JSON.stringify({ mcpServers: { [name]: server } }, null, 2)}\n`,
      }))
    );

  /** Path -> the part of that file about this server. */
  return Effect.fnUntraced(function* (name: string) {
    const files = yield* Effect.all([
      ...(yield* lists.mcpFiles).map(toml),
      json("~/.claude.json"),
      toml("~/.codex/config.toml"),
    ]);
    return new Map(
      files.flatMap(({ path, servers, show }) =>
        Object.hasOwn(servers, name)
          ? [[path, show(name, mask(servers[name]))] as const]
          : []
      )
    );
  });
});
