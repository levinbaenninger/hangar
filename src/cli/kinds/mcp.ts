import { isDeepStrictEqual } from "node:util";

import { Effect } from "effect";

import {
  claudeServer,
  describeServer,
  makeInstalledServers,
} from "../agents/servers.ts";
import type { McpServer } from "../agents/servers.ts";
import { Lists } from "../lists/lists.ts";
import type { Command } from "../system/shell.ts";
import type { KindRules, Notes } from "./kind.ts";

const notesOf = (servers: readonly (readonly [string, McpServer])[]): Notes =>
  Object.fromEntries(
    servers.map(([name, server]) => [name, describeServer(server)])
  );

/** Both agents have it, just as the list says. */
const isSetUp = (
  wanted: McpServer,
  claude: McpServer | undefined,
  codex: McpServer | undefined
) => {
  const here: Readonly<Record<string, unknown>> = { ...codex };
  return (
    isDeepStrictEqual(claude && claudeServer(claude), claudeServer(wanted)) &&
    Object.entries(wanted).every(([field, value]) =>
      isDeepStrictEqual(here[field], value)
    )
  );
};

/** MCP servers, which Claude Code and Codex each keep in a file of their own. */
export const makeMcp = Effect.gen(function* () {
  const lists = yield* Lists;
  const installed = yield* makeInstalledServers;
  const both = Effect.all([installed.claude, installed.codex]);

  return {
    find: Effect.gen(function* () {
      const wanted = yield* lists.mcp;
      const [claude, codex] = yield* both;
      const here = Object.entries({ ...codex, ...claude }).filter(([name]) => {
        const server = wanted[name];
        return !server || isSetUp(server, claude[name], codex[name]);
      });
      return {
        installed: notesOf(here),
        wanted: notesOf(Object.entries(wanted)),
      };
    }),
    keepLine: () => Effect.succeed("To keep it, copy it into agents/mcp.toml."),
    present: both.pipe(
      Effect.map(([claude, codex]) => Object.keys({ ...claude, ...codex }))
    ),
    uninstall: Effect.fnUntraced(function* (names) {
      const [claude, codex] = yield* both;
      return names.flatMap((name): readonly Command[] => [
        ...(name in claude
          ? [["claude", "mcp", "remove", "--scope", "user", name] as const]
          : []),
        ...(name in codex ? [["codex", "mcp", "remove", name] as const] : []),
      ]);
    }),
  } satisfies KindRules;
});
