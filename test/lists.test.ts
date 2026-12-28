import { describe, expect, it } from "@effect/vitest";

import { insertIntoTable, removeLine } from "../src/cli/lists.ts";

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
