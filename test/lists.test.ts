import { describe, expect, it } from "@effect/vitest";

import {
  assignInBrewfile,
  brewfileHeadings,
  brewfileLimits,
  brewfileProfiles,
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

const assign = (
  type: "brew" | "cask",
  name: string,
  profile: string | null,
  before = brewfile
) => assignInBrewfile(before, type, name, profile) ?? "";

describe("profiles in the Brewfile", () => {
  it("adds one to a line, and keeps its condition and comment", () => {
    const next = assign(
      "brew",
      "dotnet",
      "work",
      assign("cask", "hex", "work")
    );

    expect(next).toContain(
      'cask "someone/tap/hex" if OS.mac? && profile?("work")\n'
    );
    expect(next).toContain(
      '  brew "dotnet" if profile?("work") # the newest\n'
    );
    expect(next.match(/def profile\?/gu)).toHaveLength(1);
    expect(brewfileProfiles(next)).toStrictEqual(
      new Map([
        ["brew dotnet", "work"],
        ["cask hex", "work"],
      ])
    );
  });

  it("changes it, and takes it back", () => {
    const work = assign(
      "brew",
      "dotnet",
      "work",
      assign("cask", "hex", "work")
    );
    const both = assign(
      "brew",
      "dotnet",
      null,
      assign("cask", "hex", null, work)
    );

    expect(assign("cask", "hex", "private", work)).toContain(
      'if OS.mac? && profile?("private")\n'
    );
    expect(both.endsWith(brewfile)).toBeTruthy();
  });

  it("knows when there is no such line", () => {
    expect(assignInBrewfile(brewfile, "brew", "hex", "work")).toBeUndefined();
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

describe("what only some machines want", () => {
  it("comes from the conditions of a line and of the block around it", () => {
    const conditional = `def profile?(name)
  File.read("x").include?(name)
end
def host?(name) = \`hostname\`.strip == name

brew "jq"
brew "texlive" unless host?("c-3po") # big
brew "azure-cli" if profile?("work")
if OS.mac?
  cask "someone/tap/hex"
  cask "teams" if profile?("work")
end
unless OS.mac?
  brew "podman"
end
brew "fzf" # if you like it
`;
    const limits = brewfileLimits(conditional);

    expect([...limits].map(([entry, { only }]) => [entry, only])).toStrictEqual(
      [
        ["brew texlive", "Not on c-3po"],
        ["brew azure-cli", "Work only"],
        ["cask hex", "Mac only"],
        ["cask teams", "Mac only, Work only"],
        ["brew podman", "Linux only"],
      ]
    );
    expect(limits.get("cask hex")?.name).toBe("someone/tap/hex");
  });
});
