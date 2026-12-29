import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";

import {
  assignInBrewfile,
  dropFromBrewfile,
  parseBrewfile,
} from "../src/cli/lists/brewfile.ts";
import type { BrewfileEntry } from "../src/cli/lists/brewfile.ts";
import { configHeadings } from "../src/cli/lists/config.ts";
import { Lists } from "../src/cli/lists/lists.ts";
import {
  agentsLine,
  dropKey,
  dropTable,
  insertIntoTable,
  removeLine,
} from "../src/cli/lists/toml.ts";
import { shortName } from "../src/shared/domain.ts";
import { makeMachine } from "./fixture.ts";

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

# Added with \`hangar add\`
cask "someone/tap/hex" if OS.mac?
`;

const kinds = { brew: "tool", cask: "app" } as const;

/** `brew dotnet` for the line of a tool, without its tap. */
const label = ({ kind, name }: BrewfileEntry) =>
  `${kind === "app" ? "cask" : "brew"} ${shortName(name)}`;

describe("taking things off a list", () => {
  it.each([
    ["with a comment", "brew", "dotnet", '  brew "dotnet" # the newest\n'],
    ["with a condition", "cask", "hex", 'cask "someone/tap/hex" if OS.mac?\n'],
    ["of the right type only", "cask", "fzf", '  cask "fzf"\n'],
  ] as const)("finds a Brewfile line %s", (_, type, name, line) => {
    expect(dropFromBrewfile(brewfile, kinds[type], name)).toBe(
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
    const headings = new Map(
      parseBrewfile(brewfile).map((entry) => [label(entry), entry.heading])
    );

    expect(headings.get("brew fzf")).toBe("Shell & Terminal");
    expect(headings.get("brew dotnet@8")).toBe("Languages");
  });
});

const assign = (
  type: "brew" | "cask",
  name: string,
  profile: string | null,
  before = brewfile
) => assignInBrewfile(before, kinds[type], name, profile) ?? "";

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
    expect(
      new Map(
        parseBrewfile(next).flatMap((entry) =>
          entry.profile === null ? [] : [[label(entry), entry.profile] as const]
        )
      )
    ).toStrictEqual(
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
    expect(assignInBrewfile(brewfile, "tool", "hex", "work")).toBeUndefined();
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
else # a Mac
  cask "zed"
end
brew "fzf" # if you like it
brew "gh" unless profile?("work")
brew "vim" # was once: if profile?("work")
`;
    const limits = new Map(
      parseBrewfile(conditional)
        .filter(({ only }) => only !== "")
        .map((entry) => [label(entry), entry])
    );

    expect([...limits].map(([entry, { only }]) => [entry, only])).toStrictEqual(
      [
        ["brew texlive", "Not on c-3po"],
        ["brew azure-cli", "Work only"],
        ["cask hex", "Mac only"],
        ["cask teams", "Mac only, Work only"],
        ["brew podman", "Linux only"],
        ["cask zed", "Mac only"],
        ["brew gh", "Not for Work"],
      ]
    );
    expect(limits.get("brew gh")?.profile).toBeNull();
    expect(limits.get("cask hex")?.name).toBe("someone/tap/hex");
  });
});

describe("every list, also those for one profile", () => {
  const folder = "~/.config/mise";
  const all = `[skills]
a = "x/y" # mine
b = "x/y"

[codex-skills]
a = "x/y"

[claude-plugins]
"a@b" = "x"

[npm]
"@x/a" = ""

[ignore]
a = ""
`;

  it.effect("loses only what is taken off", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const files = ["agents.toml", "agents.work.toml"];
      for (const file of files) {
        yield* machine.write(`${folder}/${file}`, all);
      }
      yield* machine.write(`${folder}/agents.local.toml`, all);
      const server = '[mcp_servers.a]\nurl = "x"\n';
      yield* machine.write(`${folder}/agents/mcp.work.toml`, server);
      yield* Effect.gen(function* () {
        const lists = yield* Lists;
        const left = () => machine.read(`${folder}/agents.work.toml`);
        yield* lists.drop("skill", "a");

        expect(yield* left()).toBe(
          all
            .replace('a = "x/y" # mine\n', "")
            .replace('[codex-skills]\na = "x/y"\n', "[codex-skills]\n")
        );

        yield* lists.drop("plugin", "a@b");
        yield* lists.drop("npm", "@x/a");
        yield* lists.drop("ignore", "a");
        yield* lists.drop("mcp", "a");
        yield* lists.drop("app", "none");

        expect(yield* left()).toBe(
          '[skills]\nb = "x/y"\n\n[codex-skills]\n\n[claude-plugins]\n\n[npm]\n\n[ignore]\n'
        );
        expect(yield* machine.read(`${folder}/agents.toml`)).toBe(
          yield* left()
        );
        expect(yield* machine.read(`${folder}/agents.local.toml`)).toBe(all);
        expect(yield* machine.read(`${folder}/agents/mcp.work.toml`)).toBe("");
      }).pipe(Effect.provide(machine.layer));
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("is not saved when it would no longer parse", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const list = `${folder}/agents.toml`;
      yield* machine.write(list, '[npm]\na = ""\n');
      const error = yield* Lists.use((lists) =>
        lists.write(agentsLine("npm", "a", ""))
      ).pipe(Effect.provide(machine.layer), Effect.flip);

      expect(error.message).toContain("agents.toml: ");
      expect(yield* machine.read(list)).toBe('[npm]\na = ""\n');
    }).pipe(Effect.provide(NodeServices.layer))
  );
});
