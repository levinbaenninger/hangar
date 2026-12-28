import { Effect, Layer, Option, Stream } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { AsyncResult, Atom, AtomRpc } from "effect/reactivity";
import { RpcClient, RpcSerialization } from "effect/rpc";

import { isForOthers, itemId, kindTitles } from "../shared/domain.ts";
import type {
  Item,
  ItemState,
  Kind,
  OtherApp,
  Overview,
  Task,
  TaskEvent,
  TrackedFile,
} from "../shared/domain.ts";
import { toGroups } from "../shared/groups.ts";
import { DotRpcs, leavePath, rpcPath, tokenHeader } from "../shared/rpc.ts";

const token =
  document.querySelector<HTMLMetaElement>('meta[name="dot-token"]')?.content ??
  "";

export class DotClient extends AtomRpc.Service<DotClient>()(
  "dot/web/DotClient",
  {
    group: DotRpcs,
    protocol: RpcClient.layerProtocolHttp({
      transformClient: HttpClient.mapRequest(
        HttpClientRequest.setHeader(tokenHeader, token)
      ),
      url: rpcPath,
    }).pipe(
      Layer.provide([RpcSerialization.layerNdjson, FetchHttpClient.layer])
    ),
  }
) {}

/** Anything a list can show and the side panel can explain. */
export type Entry =
  | { readonly type: "item"; readonly id: string; readonly item: Item }
  | { readonly type: "file"; readonly id: string; readonly file: TrackedFile }
  | { readonly type: "other"; readonly id: string; readonly app: OtherApp };

export const entryName = (entry: Entry) => {
  switch (entry.type) {
    case "item": {
      return entry.item.title;
    }
    case "file": {
      return entry.file.path;
    }
    case "other": {
      return entry.app.name;
    }
    default: {
      return entry satisfies never;
    }
  }
};

/** Calls that change something name these keys, so what they changed is loaded again. */
export const overviewKeys = ["overview"];
export const networkKeys = ["network"];

/** Counts how often the user came back to this page. */
const returnsAtom = Atom.readable((get) => {
  let count = 0;
  const update = () => {
    count += 1;
    get.setSelf(count);
  };
  addEventListener("focus", update);
  get.addFinalizer(() => {
    removeEventListener("focus", update);
  });
  return count;
});

export const overviewAtom = DotClient.query("Overview", undefined, {
  reactivityKeys: overviewKeys,
}).pipe(
  // An agent or a terminal may have changed something in the meantime.
  Atom.makeRefreshOnSignal(returnsAtom),
  Atom.keepAlive
);

export const networkAtom = DotClient.query("Network", undefined, {
  reactivityKeys: networkKeys,
}).pipe(Atom.keepAlive);

export const iconsAtom = Atom.map(
  DotClient.query("Icons", undefined, { reactivityKeys: overviewKeys }).pipe(
    Atom.makeRefreshOnSignal(returnsAtom),
    Atom.keepAlive
  ),
  (result) =>
    AsyncResult.getOrElse(result, (): Readonly<Record<string, string>> => ({}))
);

interface Connection {
  readonly isOpen: boolean;
  /** Why edits are not being saved or pushed. */
  readonly problems: readonly string[];
}

/** A new server has a new token, and only a reload gets that. */
const reloadIfRestarted = Effect.tryPromise(async () => {
  const response = await fetch("/");
  const page = await response.text();
  if (page.includes('name="dot-token"') && !page.includes(token)) {
    location.reload();
  }
}).pipe(Effect.ignore);

/**
 * Tells the server that a page is open, and hears about the files. After a lost
 * connection it tries again for as long as the page is open.
 */
export const connectionAtom = DotClient.runtime
  .atom(
    Stream.unwrap(
      DotClient.use((client) =>
        Effect.succeed(client("SyncProblems", undefined))
      )
    ).pipe(
      Stream.map((problems): Connection => ({ isOpen: true, problems })),
      Stream.catchCause(() => Stream.empty),
      Stream.concat(Stream.make<[Connection]>({ isOpen: false, problems: [] })),
      Stream.concat(
        Stream.fromEffectDrain(
          reloadIfRestarted.pipe(Effect.andThen(Effect.sleep("2 seconds")))
        )
      ),
      Stream.forever
    )
  )
  .pipe(
    Atom.keepAlive,
    Atom.map((result) => Option.getOrUndefined(AsyncResult.value(result)))
  );

addEventListener("pagehide", () => {
  void fetch(leavePath, {
    headers: { [tokenHeader]: token },
    keepalive: true,
    method: "POST",
  });
});

type Decisions = Readonly<Record<string, ItemState>>;
/** Decisions show at once, before the new overview arrives. */
export const decisionsAtom = Atom.make<Decisions>({}).pipe(Atom.keepAlive);

const toEntries = (
  overview: Overview,
  decisions: Decisions
): readonly Entry[] => [
  ...overview.sections.flatMap((section) =>
    section.items.map((item): Entry => {
      const id = itemId(item);
      // Only a kept item gets a profile, so that decision is old news.
      const state = isForOthers(item.state)
        ? item.state
        : (decisions[id] ?? item.state);
      return { id, item: { ...item, state }, type: "item" };
    })
  ),
  ...overview.otherApps.map((app): Entry => ({
    app,
    id: `other ${app.name}`,
    type: "other",
  })),
  ...overview.files.map((file): Entry => ({
    file,
    id: `file ${file.path}`,
    type: "file",
  })),
];

export const entriesAtom = Atom.make((get): readonly Entry[] =>
  Option.match(AsyncResult.value(get(overviewAtom)), {
    onNone: () => [],
    onSome: (overview) => toEntries(overview, get(decisionsAtom)),
  })
);

export const itemsAtom = Atom.map(entriesAtom, (entries) =>
  entries.flatMap((entry) => (entry.type === "item" ? [entry.item] : []))
);
export const profilesAtom = Atom.map(overviewAtom, (result) =>
  Option.match(AsyncResult.value(result), {
    onNone: (): Overview["profiles"] => ({ all: [], here: [] }),
    onSome: ({ profiles }) => profiles,
  })
);
export const groupsAtom = Atom.map(itemsAtom, toGroups);
export const missingAtom = Atom.map(itemsAtom, (items) =>
  items.filter((item) => item.state === "missing")
);

/** The pages in the sidebar. A kind is the list of that kind. */
export const pages = [
  "today",
  "machines",
  "files",
  "app",
  "tool",
  "skill",
  "plugin",
  "mcp",
  "npm",
  "other",
] as const satisfies readonly (
  | Kind
  | "today"
  | "machines"
  | "files"
  | "other"
)[];
export type Page = (typeof pages)[number];

export const pageTitles: Record<Page, string> = {
  ...kindTitles,
  files: "Files",
  machines: "Machines",
  other: "Other apps",
  today: "Today",
};

export const pagePaths: Record<Page, string> = {
  app: "/apps",
  files: "/files",
  machines: "/machines",
  mcp: "/mcp",
  npm: "/npm",
  other: "/other-apps",
  plugin: "/plugins",
  skill: "/skills",
  today: "/",
  tool: "/tools",
};

/** The lists of what is on this machine. */
export const installedPages: readonly Page[] = pages.slice(3);

/** Whether an entry is only there to say that other machines have it. */
export const isAway = (entry: Entry) =>
  entry.type === "item"
    ? entry.item.state === "away"
    : entry.type === "file" && entry.file.only !== "";

/** The page that lists an entry. */
export const pageOf = (entry: Entry): Page => {
  if (entry.type === "item") {
    return entry.item.kind;
  }
  return entry.type === "file" ? "files" : "other";
};

export const pageEntriesAtom = Atom.family((page: Page) =>
  Atom.map(entriesAtom, (entries) =>
    entries.filter((entry) => pageOf(entry) === page)
  )
);

export const keepAtom = DotClient.mutation("Keep");
export const ignoreAtom = DotClient.mutation("Ignore");
export const undoAtom = DotClient.mutation("Undo");
export const assignAtom = DotClient.mutation("Assign");
export const useProfilesAtom = DotClient.mutation("UseProfiles");
export const shareAtom = DotClient.mutation("SharePort");
export const openPermissionsAtom = DotClient.mutation("OpenPermissions");
export const stopSharingAtom = DotClient.mutation("StopSharing");

export interface LogLine {
  readonly text: string;
  readonly type: "command" | "output" | "failure";
}
export interface TaskLog {
  readonly failed: readonly string[];
  readonly finished: boolean;
  readonly lines: readonly LogLine[];
}
export const emptyLog: TaskLog = { failed: [], finished: false, lines: [] };
const maxLines = 500;

export const addToLog = (log: TaskLog, event: TaskEvent): TaskLog => {
  const withLine = (type: LogLine["type"], text: string): TaskLog => ({
    ...log,
    lines: [...log.lines, { text, type }].slice(-maxLines),
  });
  switch (event._tag) {
    case "Started": {
      return withLine("command", event.command);
    }
    case "Output": {
      return withLine("output", event.line);
    }
    case "Failed": {
      return withLine("failure", `This step failed: ${event.command}`);
    }
    case "Finished": {
      return { ...log, failed: event.failed, finished: true };
    }
    default: {
      return event satisfies never;
    }
  }
};

/** Runs a task and collects what it says. */
export const taskAtom = DotClient.runtime
  .fn(
    (task: Task) =>
      Stream.unwrap(
        DotClient.use((client) => Effect.succeed(client("Perform", { task })))
      ).pipe(Stream.scan(() => emptyLog, addToLog)),
    { reactivityKeys: [...overviewKeys, ...networkKeys] }
  )
  .pipe(Atom.keepAlive);

/** A task with the words the dialog needs for it. */
export interface Plan {
  readonly task: Task;
  /** Left out when it needs no question. */
  readonly ask?: {
    readonly action: string;
    readonly text: string;
    readonly title: string;
  };
  readonly doing: string;
  readonly done: string;
  readonly failed: string;
  /** What it is about, when the title only counts them. */
  readonly names: readonly string[];
  /** Does the same in a terminal, where it can ask for a password. */
  readonly terminal: string | null;
}
/** What the dialog asks about, does, or has done. */
export const planAtom = Atom.make<Plan | undefined>(undefined).pipe(
  Atom.keepAlive
);

/** What a skill, a plugin or a file has inside. */
export const contentsAtom = Atom.family((id: string) => {
  const [type = "", name = "", path = ""] = id.split("\n");
  return DotClient.query("Read", {
    name,
    path,
    type:
      type === "file" || type === "plugin" || type === "mcp" ? type : "skill",
  });
});
export const contentsId = (
  type: "file" | "mcp" | "plugin" | "skill",
  name: string,
  path: string
) => [type, name, path].join("\n");

const isType = <T extends Entry["type"]>(
  entry: Entry,
  type: T
): entry is Extract<Entry, { readonly type: T }> => entry.type === type;

/** The entry when it is of this type, for narrowing in a view. */
export const ifType = <T extends Entry["type"]>(
  entry: Entry,
  type: T
): Extract<Entry, { readonly type: T }> | undefined =>
  isType(entry, type) ? entry : undefined;

export const paletteOpenAtom = Atom.make(false).pipe(Atom.keepAlive);
