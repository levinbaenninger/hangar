import { Effect, Schema } from "effect";
import { stringify } from "smol-toml";

import { Lists } from "../lists/lists.ts";
import { makeReadData } from "../system/files.ts";

const secretName =
  /key|token|secret|passw|pwd|auth|credential|cookie|session|bearer/iu;
const hidden = "••••••";

/** Secrets that stand inside a longer text: `?api_key=x`, `--token=x`, `Bearer x`. */
const maskText = (text: string) =>
  text
    .replaceAll(
      /(?<name>[\w-]*(?:key|token|secret|passw|auth)[\w-]*=)[^&\s]+/giu,
      `$<name>${hidden}`
    )
    .replaceAll(/(?<name>\bBearer\s+)\S+/giu, `$<name>${hidden}`)
    .replaceAll(/(?<name>:\/\/[^/\s:@]+:)[^/\s@]+@/gu, `$<name>${hidden}@`);

/** One word of a command. `--api-key` is followed by the key itself. */
export const maskWord = (word: string, before: unknown) =>
  typeof before === "string" &&
  /^--?[\w-]+$/u.test(before) &&
  secretName.test(before)
    ? hidden
    : maskText(word);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The same definition without its secrets. Every header may be one. */
export const mask = (value: unknown, isSecret = false): unknown => {
  if (typeof value === "string") {
    return isSecret ? hidden : maskText(value);
  }
  if (Array.isArray(value)) {
    return value.map((one: unknown, index) =>
      typeof one === "string" && !isSecret
        ? maskWord(one, value[index - 1])
        : mask(one, isSecret)
    );
  }
  if (!isRecord(value)) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([name, one]) => {
      // These name a variable, and don't hold what is in it.
      const isName = /_env_vars?$|^env_/u.test(name);
      const isHeaders = name.endsWith("headers");
      return [
        name,
        mask(one, !isName && (isSecret || isHeaders || secretName.test(name))),
      ];
    })
  );
};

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
