import { describe, expect, it } from "@effect/vitest";

import type { NetworkOverview, TaskEvent } from "../../src/shared/domain.ts";
import { itemFacts, readable } from "../../src/web/detail/facts.ts";
import { quoted } from "../../src/web/format.ts";
import { toAddresses } from "../../src/web/machines/addresses.ts";
import { peerStatus } from "../../src/web/machines/peers.ts";
import { search } from "../../src/web/palette/search.ts";
import type { Action } from "../../src/web/palette/search.ts";
import { addToLog, emptyLog, needsPassword } from "../../src/web/tasks/log.ts";
import { removePlan } from "../../src/web/tasks/plans.ts";
import { toConcerns } from "../../src/web/today/concerns.ts";
import { item, overview, peer } from "./items.ts";

const action = (title: string, words = ""): Action => ({
  icon: "tool",
  id: title,
  run: () => {},
  title,
  words,
});

const say = (line: string): TaskEvent => ({ _tag: "Output", line });

const day = 86_400_000;
const network: NetworkOverview = {
  error: null,
  machines: [
    peer({ isSelf: true, keyExpiry: 5 * day, name: "mac" }),
    peer({ keyExpiry: 90 * day }),
  ],
  name: "mac",
  ports: [
    {
      isApp: false,
      isOnLan: true,
      port: 3000,
      program: "api",
      url: "http://mac:3000",
    },
    {
      isApp: true,
      isOnLan: false,
      port: 60_000,
      program: "App",
      url: "http://mac:60000",
    },
    { isApp: false, isOnLan: false, port: 5173, program: "facet", url: null },
  ],
  shares: [],
  warnings: [],
};

describe("commands to copy", () => {
  it("quotes a name only when a shell would split it", () => {
    expect(quoted("python@3.15")).toBe("python@3.15");
    expect(quoted("Bob's App")).toBe(String.raw`'Bob'\''s App'`);
  });

  it("leaves the home folder outside the quotes", () => {
    expect(quoted("~/.zshrc")).toBe("~/.zshrc");
    expect(quoted("~/Library/My App/a.json")).toBe("~/'Library/My App/a.json'");
  });
});

describe("what Today says needs the user", () => {
  const nothing = {
    missing: [],
    network: undefined,
    now: 0,
    overview: undefined,
    syncProblems: [],
  };

  it("is quiet when all is well", () => {
    expect(toConcerns({ ...nothing, overview: overview([]) })).toStrictEqual(
      []
    );
  });

  it("names files, missing things, keys and lists it could not check", () => {
    const concerns = toConcerns({
      missing: [item({ kind: "tool", name: "jq", state: "missing" })],
      network,
      now: 0,
      overview: {
        ...overview([]),
        sections: [{ error: "no brew", items: [], kind: "app" }],
      },
      syncProblems: ["2 changes are not pushed"],
    });

    expect(concerns.map(({ title }) => title)).toStrictEqual([
      "Files are not synced",
      "1 missing on this machine",
      "This machine leaves Tailscale on 6 January",
      "Could not check: Apps",
    ]);
  });
});

describe("machines", () => {
  it("lists what others can open, without random ports of apps", () => {
    expect(toAddresses(network).map(({ url }) => url)).toStrictEqual([
      "http://mac:3000",
    ]);
  });

  it("says when a machine was there", () => {
    const away = { keyExpiry: null, online: false };

    expect(peerStatus(peer({}), 0)).toBe("Online");
    expect(peerStatus(peer({ ...away, lastSeen: 0 }), 3 * day)).toBe(
      "3 days ago"
    );
    expect(peerStatus(peer(away), 0)).toBe("Offline");
  });
});

describe("the panel of an item", () => {
  it("explains only what is known", () => {
    const facts = itemFacts(
      item({ kind: "skill", name: "tdd", note: "a/b", state: "missing" })
    );

    expect(facts).toStrictEqual([
      { label: "Status", text: "Missing here" },
      { label: "Source", text: "a/b" },
    ]);
  });

  it("opens skills only where they are, and MCP servers always", () => {
    expect(
      readable(item({ kind: "skill", name: "tdd", state: "missing" }))
    ).toBeUndefined();
    expect(
      readable(item({ kind: "mcp", name: "docs", state: "missing" }))
    ).toStrictEqual({ name: "docs", type: "mcp" });
  });
});

describe("the palette", () => {
  it("puts names that start with the text first", () => {
    const all = [action("rg", "like git grep"), action("legit"), action("git")];

    expect(search(all, " Git ").map(({ title }) => title)).toStrictEqual([
      "git",
      "legit",
      "rg",
    ]);
  });
});

describe("tasks", () => {
  it("offers a command that a terminal understands", () => {
    const [app, tool] = [
      item({ kind: "app", name: "zed", remove: "uninstall" }),
      item({ kind: "tool", name: "a/tap/jq", remove: "uninstall" }),
    ];

    expect(removePlan([tool]).terminal).toBe("hangar remove jq");
    expect(removePlan([app, tool]).terminal).toBeNull();
  });

  it("keeps the end of a long log and sees why it stopped", () => {
    let log = emptyLog;
    for (let index = 0; index < 600; index += 1) {
      log = addToLog(log, say(String(index)));
    }

    expect(log.lines).toHaveLength(500);
    expect(needsPassword(log)).toBeFalsy();

    log = addToLog(log, say("sudo: a password is required"));

    expect(needsPassword(log)).toBeTruthy();
  });
});
