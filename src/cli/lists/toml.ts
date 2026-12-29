import { ListLine } from "../../shared/domain.ts";
import type { Protocol } from "../../shared/domain.ts";

// Everything here edits the text, so comments, order and alignment stay.

const bare = /^[\w-]+$/u;
const key = (name: string) => (bare.test(name) ? name : JSON.stringify(name));

export type AgentsTable =
  | "claude-plugins"
  | "codex-skills"
  | "ignore"
  | "npm"
  | "plugin-folders"
  | "skills";

/** A line of agents.toml, with the table it belongs to in front: `[npm] "t3" = ""`. */
export const agentsLine = (table: AgentsTable, name: string, value: string) =>
  new ListLine({
    file: "agents.toml",
    line: `[${table}] ${key(name)} = ${JSON.stringify(value)}`,
  });

/** A line of shares.toml: `[r2-d2] 5173 = "http"`. */
export const shareLine = (machine: string, port: number, protocol: Protocol) =>
  new ListLine({
    file: "shares.toml",
    line: `[${machine}] ${port} = ${JSON.stringify(protocol)}`,
  });

/** Takes such a line apart again. One of the Brewfile is in no table. */
export const splitLine = ({ file, line }: ListLine) => {
  const found =
    file === "Brewfile"
      ? undefined
      : /^\[(?<table>[\w-]+)\] (?<entry>.*)$/su.exec(line)?.groups;
  return { entry: found?.entry ?? line, table: found?.table };
};

/** Puts the entry at the end of its table. */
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
