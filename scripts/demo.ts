// Serves the page with made-up data, to work on it or to show it. It looks at
// nothing on this machine and changes nothing. Prints the address.
import { createServer } from "node:http";

import {
  NodeHttpServer,
  NodeRuntime,
  NodeServices,
} from "@effect/platform-node";
import { Console, Effect, FileSystem, Layer, Ref, Stream } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";

import { ListLine, itemId } from "../src/shared/domain.ts";
import type {
  Item,
  ItemKey,
  ItemState,
  Kind,
  NetworkOverview,
  Overview,
} from "../src/shared/domain.ts";
import {
  HangarError,
  HangarRpcs,
  leavePath,
  rpcPath,
} from "../src/shared/rpc.ts";

const port = Number(process.env.HANGAR_PORT ?? 4749);
const now = Date.now();
const day = 86_400_000;

type Known = Partial<Item> & Pick<Item, "name">;

const items = (kind: Kind, all: readonly Known[]): readonly Item[] =>
  all.map((known) => ({
    about: "",
    homepage: null,
    keep: new ListLine({ file: "Brewfile", line: `brew "${known.name}"` }),
    kind,
    note: "",
    only: "",
    origin: "",
    profile: null,
    remove: "uninstall",
    state: "listed",
    title: known.name,
    ...known,
  }));

const overview: Overview = {
  files: [
    {
      changedAt: now - day,
      only: "",
      origin: "Shell",
      path: "~/.zshrc",
      type: "file",
    },
    {
      changedAt: null,
      only: "",
      origin: "Editor",
      path: "~/.config/nvim",
      type: "folder",
    },
    {
      changedAt: now - 9 * day,
      only: "",
      origin: "Git",
      path: "~/.gitconfig",
      type: "file",
    },
  ],
  host: "laptop",
  otherApps: [
    {
      cask: {
        about: "Reads and writes markdown",
        change: "",
        homepage: "https://obsidian.md/",
        hurdle: null,
        name: "obsidian",
        needsTerminal: false,
        way: "adopt",
      },
      isFromStore: false,
      name: "Obsidian",
    },
  ],
  profiles: { all: ["private", "work"], here: ["private"] },
  sections: [
    {
      error: null,
      items: items("app", [
        {
          about: "Terminal emulator",
          name: "ghostty",
          origin: "Development",
          title: "Ghostty",
        },
        {
          about: "Code editor",
          name: "zed",
          origin: "Development",
          title: "Zed",
        },
        { about: "Video player", name: "vlc", state: "unlisted", title: "VLC" },
        {
          about: "Meetings",
          name: "microsoft-teams",
          only: "Work only",
          profile: "work",
          state: "away",
          title: "Microsoft Teams",
        },
      ]),
      kind: "app",
    },
    {
      error: null,
      items: items("tool", [
        {
          about: "Command-line JSON processor",
          homepage: "https://jqlang.org/",
          name: "jq",
          origin: "Text",
        },
        {
          about: "Search tool like grep and The Silver Searcher",
          name: "ripgrep",
          origin: "Text",
        },
        {
          about: "Command-line fuzzy finder written in Go",
          name: "fzf",
          origin: "Shell",
        },
        {
          about: "Shell extension to navigate your filesystem faster",
          name: "zoxide",
          origin: "Shell",
          remove: "unlist",
          state: "missing",
        },
        {
          about: "Syntax-highlighting pager for git and diff output",
          name: "git-delta",
          state: "unlisted",
        },
        {
          about: "Terraform's open source fork",
          name: "opentofu",
          state: "unlisted",
        },
      ]),
      kind: "tool",
    },
    {
      error: null,
      items: items("skill", [
        {
          about: "Test first, then code.",
          name: "tdd",
          note: "mattpocock/skills",
          origin: "mattpocock/skills",
        },
        {
          about: "Finds and installs skills.",
          name: "find-skills",
          note: "vercel-labs/skills",
          origin: "vercel-labs/skills",
          state: "unlisted",
        },
      ]),
      kind: "skill",
    },
    {
      error: null,
      items: items("plugin", [
        { name: "mattpocock-skills@mattpocock", note: "mattpocock/skills" },
      ]),
      kind: "plugin",
    },
    {
      error: null,
      items: items("mcp", [
        { name: "playwright", note: "npx -y @playwright/mcp@latest" },
      ]),
      kind: "mcp",
    },
    {
      error: null,
      items: items("npm", [{ name: "vercel", note: "deploys things" }]),
      kind: "npm",
    },
  ],
};

const machine = {
  isSelf: false,
  keyExpiry: null,
  lastSeen: null,
  online: true,
};
const network: NetworkOverview = {
  error: null,
  machines: [
    {
      ...machine,
      isSelf: true,
      keyExpiry: now + 12 * day,
      name: "laptop",
      os: "macOS",
    },
    { ...machine, name: "server", os: "linux" },
    {
      ...machine,
      lastSeen: now - 3 * day,
      name: "desktop",
      online: false,
      os: "windows",
    },
  ],
  name: "laptop",
  ports: [
    {
      isApp: false,
      isOnLan: false,
      port: 3000,
      program: "api (node)",
      url: null,
    },
  ],
  shares: [
    {
      active: true,
      machine: "laptop",
      onList: true,
      port: 5173,
      program: "website (node)",
      protocol: "http",
      url: "http://laptop:5173",
    },
  ],
  warnings: [],
};

const pretend = Effect.fail(
  new HangarError({ message: "This is a demo, so nothing happens." })
);

/** Keep, Ignore and Undo work, but only on the made-up items. */
const handlers = HangarRpcs.toLayer(
  Effect.gen(function* () {
    const states = yield* Ref.make<Readonly<Record<string, ItemState>>>({});
    const decide = (item: ItemKey, state: ItemState) =>
      Ref.update(states, (all) => ({ ...all, [itemId(item)]: state })).pipe(
        Effect.as(new ListLine({ file: "Brewfile", line: itemId(item) }))
      );
    return HangarRpcs.of({
      Assign: () => pretend,
      Icons: () => Effect.succeed({}),
      Ignore: (item) => decide(item, "ignored"),
      Keep: (item) => decide(item, "listed"),
      Network: () => Effect.succeed(network),
      OpenPermissions: () => pretend,
      Overview: () =>
        Ref.get(states).pipe(
          Effect.map((all) => ({
            ...overview,
            sections: overview.sections.map((section) => ({
              ...section,
              items: section.items.map((item) => ({
                ...item,
                state: all[itemId(item)] ?? item.state,
              })),
            })),
          }))
        ),
      Perform: () => Stream.fromEffect(pretend),
      Read: ({ name }) =>
        Effect.succeed({
          files: [],
          location: name,
          path: "",
          text: "# Made up\n\nThis is a demo.\n",
        }),
      SharePort: () => pretend,
      StopSharing: () => pretend,
      SyncProblems: () => Stream.make([]).pipe(Stream.concat(Stream.never)),
      Undo: ({ line }) =>
        Ref.update(states, (all) => ({ ...all, [line]: "unlisted" as const })),
      UseProfiles: () => pretend,
    });
  })
);

const page = HttpRouter.add(
  "GET",
  "/*",
  FileSystem.FileSystem.use((fs) => fs.readFileString("dist/hangar.html")).pipe(
    Effect.map((text) =>
      HttpServerResponse.text(text, { contentType: "text/html; charset=utf-8" })
    )
  )
);
const leave = HttpRouter.add(
  "POST",
  leavePath,
  Effect.succeed(HttpServerResponse.empty())
);
const rpc = RpcServer.layerHttp({
  group: HangarRpcs,
  path: rpcPath,
  protocol: "http",
}).pipe(Layer.provide(handlers), Layer.provide(RpcSerialization.layerNdjson));

NodeRuntime.runMain(
  Console.log(`Hangar with made-up data: http://127.0.0.1:${port}/`).pipe(
    Effect.andThen(
      Layer.launch(
        HttpRouter.serve(Layer.mergeAll(page, leave, rpc), {
          disableListenLog: true,
          disableLogger: true,
        }).pipe(
          Layer.provide(
            NodeHttpServer.layer(createServer, { host: "127.0.0.1", port })
          ),
          Layer.provide(NodeServices.layer)
        )
      )
    )
  )
);
