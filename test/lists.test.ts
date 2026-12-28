import { describe, expect, it } from "@effect/vitest";

import {
  brewfileHeadings,
  configHeadings,
  dropFromBrewfile,
  dropKey,
  dropTable,
  insertIntoTable,
  removeLine,
} from "../src/cli/lists.ts";

const text = `# Skills
[skills]
a = "x"

# Tools
[npm]
`;

describe("the lists keep their comments and order", () => {
  it("adds an entry at the end of its table", () => {
    expect(insertIntoTable(text, "skills", 'b = "y"')).toBe(
      text.replace('a = "x"\n', 'a = "x"\nb = "y"\n')
    );
  });

  it("adds the first entry of an empty table", () => {
    expect(insertIntoTable(text, "npm", 't3 = ""')).toBe(
      text.replace("[npm]\n", '[npm]\nt3 = ""\n')
    );
  });

  it("creates a table that is not there", () => {
    expect(insertIntoTable(text, "ignore", 'z = ""')).toContain(
      '\n[ignore]\nz = ""\n'
    );
  });

  it("takes out only the last matching line", () => {
    expect(removeLine("a\nb\na\n", "a")).toBe("a\nb\n");
    expect(removeLine("a\n", "c")).toBeUndefined();
  });
});

const brewfile = `# Shell & Terminal
brew "fzf"

if OS.mac?
  # Languages (all of them)
  brew "dotnet" # the newest
  brew "dotnet@8"
  cask "fzf"
end

# Added with \`dot add\`
cask "someone/tap/hex" if OS.mac?
`;

describe("taking things off a list", () => {
  it.each([
    ["with a comment", "brew", "dotnet", '  brew "dotnet" # the newest\n'],
    ["with a condition", "cask", "hex", 'cask "someone/tap/hex" if OS.mac?\n'],
    ["of the right type only", "cask", "fzf", '  cask "fzf"\n'],
  ] as const)("finds a Brewfile line %s", (_, type, name, line) => {
    expect(dropFromBrewfile(brewfile, type, name)).toBe(
      brewfile.replace(line, "")
    );
  });

  it("finds an aligned or quoted key, in its own table only", () => {
    const agents = `[skills]
tdd        = "a"
"with dot.s" = "b"

[ignore] # fine
tdd = ""
`;

    expect(dropKey(agents, "skills", "tdd")).toBe(
      agents.replace('tdd        = "a"\n', "")
    );
    expect(dropKey(agents, "skills", "with dot.s")).toBe(
      agents.replace('"with dot.s" = "b"\n', "")
    );
    expect(dropKey(agents, "ignore", "tdd")).toBe(
      agents.replace('tdd = ""\n', "")
    );
  });

  it("takes a server out with its own tables and comment", () => {
    const top = "# All servers\n\n";
    const one = '# About one\n[s.one]\nurl = "x"\n\n[s.one.env]\nA = "1"\n\n';
    const two = '# About two\n[s.one-more]\nurl = "y"\n';

    expect(dropTable(top + one + two, "s", "one")).toBe(top + two);
    expect(dropTable(top + one + two, "s", "one-more")).toBe(
      `${(top + one).trimEnd()}\n`
    );
  });

  it("knows the heading of each Brewfile line", () => {
    const headings = brewfileHeadings(brewfile);

    expect(headings.get("brew fzf")).toBe("Shell & Terminal");
    expect(headings.get("brew dotnet@8")).toBe("Languages");
  });
});

describe("config.toml", () => {
  it("says which files belong together", () => {
    const headings = configHeadings(`# About this file
[dotfiles]
"~/.config/mise" = { mode = "track" }

# Git and SSH. These differ.
"~/.gitconfig" = { mode = "track" }
# A remark about the next one.
"~/.ssh/config" = { mode = "track" }
`);

    expect([...headings]).toStrictEqual([
      ["~/.config/mise", "About this file"],
      ["~/.gitconfig", "Git and SSH"],
      ["~/.ssh/config", "Git and SSH"],
    ]);
  });
});
