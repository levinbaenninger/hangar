import { profileTitle, shortName } from "../../shared/domain.ts";

/** What a Brewfile lists: a `cask` is an app, a `brew` a command line tool. */
export type BrewfileKind = "app" | "tool";

/** A line that installs something. */
export interface BrewfileEntry {
  /** The comment above its block, which says what these lines are for. */
  readonly heading: string;
  readonly kind: BrewfileKind;
  /** The index of its line. */
  readonly line: number;
  /** With its tap, as Homebrew wants to hear it. */
  readonly name: string;
  /** Which machines want it, such as "Mac only". Empty when all of them do. */
  readonly only: string;
  readonly profile: string | null;
}

const entryPattern = /^\s*(?<type>brew|cask)\s+["'](?<name>[^"']+)["']/u;
const profileCall = /profile\?\("(?<profile>[^"]*)"\)/u;
const wantedProfile = new RegExp(`(?<!unless )${profileCall.source}`, "u");
const trailingComment = /\s+#.*$/u;

/** The conditions the Brewfile uses, and what they say about a machine. */
const conditions: readonly (readonly [RegExp, (name: string) => string])[] = [
  [/(?<!unless )OS\.mac\?/u, () => "Mac only"],
  [/unless OS\.mac\?|OS\.linux\?/u, () => "Linux only"],
  [/unless host\?\("(?<name>[^"]*)"\)/u, (name) => `Not on ${name}`],
  [/(?<!unless )host\?\("(?<name>[^"]*)"\)/u, (name) => `Only on ${name}`],
  [
    /unless profile\?\("(?<name>[^"]*)"\)/u,
    (name) => `Not for ${profileTitle(name)}`,
  ],
  [wantedProfile, (name) => `${profileTitle(name)} only`],
];
const describeCondition = (condition: string) => {
  if (!/\b(?:if|unless)\s/u.test(condition)) {
    return "";
  }
  const found = conditions.flatMap(([pattern, describe]) => {
    const { groups, 0: match } = pattern.exec(condition) ?? {};
    return match === undefined
      ? []
      : [describe(groups?.name ?? groups?.profile ?? "")];
  });
  return found.join(", ") || "Not for every machine";
};

/** What an `else` says about the lines after it. */
const opposite = (condition: string) =>
  condition.startsWith("if ")
    ? condition.replace("if ", "unless ")
    : condition.replace("unless ", "if ");

export const parseBrewfile = (text: string): readonly BrewfileEntry[] => {
  const entries: BrewfileEntry[] = [];
  /** The `if` and `def` around a line. Only those with a condition say something. */
  const blocks: string[] = [];
  let heading = "";
  for (const [index, line] of text.split("\n").entries()) {
    const code = line.trim();
    const { groups, 0: start = "" } = entryPattern.exec(code) ?? {};
    if (groups) {
      const rest = code.slice(start.length).replace(trailingComment, "");
      const profile = wantedProfile.exec(rest)?.groups?.profile ?? null;
      const only = describeCondition([...blocks, rest].join(" "));
      entries.push({
        heading,
        kind: groups.type === "cask" ? "app" : "tool",
        line: index,
        name: groups.name ?? "",
        only,
        profile,
      });
    } else if (code.startsWith("#")) {
      heading = code.replace(/^#+\s*/u, "").replace(/\s*[(:].*$/u, "");
    } else if (code === "") {
      heading = "";
    } else if (/^(?:if|unless)\s/u.test(code)) {
      blocks.push(code.replace(trailingComment, ""));
    } else if (/^else\b/u.test(code)) {
      blocks.push(opposite(blocks.pop() ?? ""));
    } else if (/^def [^=]+$/u.test(code)) {
      blocks.push("");
    } else if (code === "end") {
      blocks.pop();
    }
  }
  return entries;
};

/** Name without tap -> the heading above it, for all apps or all tools. */
export const headingsOf = (
  entries: readonly BrewfileEntry[],
  kind: BrewfileKind
) =>
  Object.fromEntries(
    entries
      .filter((entry) => entry.kind === kind)
      .map(({ heading, name }) => [
        shortName(name),
        // `hangar add` puts everything under one heading, which says nothing.
        heading.startsWith("Added with") ? "" : heading,
      ])
  );

/** Every line that installs this, whatever follows the name. */
const linesOf = (text: string, kind: BrewfileKind, name: string) =>
  new Set(
    parseBrewfile(text)
      .filter(
        (entry) =>
          entry.kind === kind &&
          // Homebrew itself leaves the tap out when it lists casks.
          shortName(entry.name) === shortName(name)
      )
      .map(({ line }) => line)
  );

export const dropFromBrewfile = (
  text: string,
  kind: BrewfileKind,
  name: string
) => {
  const own = linesOf(text, kind, name);
  return text
    .split("\n")
    .filter((_, index) => !own.has(index))
    .join("\n");
};

/** What the Brewfile needs for a line that ends with `if profile?("work")`. */
const profileMethod = `# A line that ends with \`if profile?("work")\` is only for machines with that
# profile. \`hangar profile\` shows and sets the profiles of a machine.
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
  kind: BrewfileKind,
  name: string,
  profile: string | null
) => {
  const own = linesOf(text, kind, name);
  if (own.size === 0) {
    return;
  }
  const next = text
    .split("\n")
    .map((line, index) => (own.has(index) ? withProfile(line, profile) : line))
    .join("\n");
  return profile === null || next.includes("def profile?")
    ? next
    : `${profileMethod}\n${next}`;
};
