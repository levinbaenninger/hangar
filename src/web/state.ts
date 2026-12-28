import { Effect, Layer, Option, Stream } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { AsyncResult, Atom, AtomRpc } from "effect/reactivity";
import { RpcClient, RpcSerialization } from "effect/rpc";

import type {
  Item,
  ItemKey,
  ItemState,
  Kind,
  Overview,
  SetupEvent,
  TrackedFile,
} from "../shared/domain.ts";
import { toGroups } from "../shared/groups.ts";
import { DotRpcs, rpcPath, tokenHeader } from "../shared/rpc.ts";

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
  | { readonly type: "other"; readonly id: string; readonly name: string };

export type ItemEntry = Extract<Entry, { readonly type: "item" }>;

export const itemId = ({ kind, name }: ItemKey) => `${kind} ${name}`;

export const entryName = (entry: Entry) => {
  switch (entry.type) {
    case "item": {
      return entry.item.title;
    }
    case "file": {
      return entry.file.path;
    }
    case "other": {
      return entry.name;
    }
    default: {
      return entry satisfies never;
    }
  }
};

/** Calls that change something name these keys, so what they changed is loaded again. */
export const overviewKeys = ["overview"];
export const networkKeys = ["network"];

export const overviewAtom = DotClient.query("Overview", undefined, {
  reactivityKeys: overviewKeys,
}).pipe(Atom.keepAlive);

export const networkAtom = DotClient.query("Network", undefined, {
  reactivityKeys: networkKeys,
}).pipe(Atom.keepAlive);

export const iconsAtom = Atom.map(
  DotClient.query("Icons", undefined).pipe(Atom.keepAlive),
  (result) =>
    AsyncResult.getOrElse(result, (): Readonly<Record<string, string>> => ({}))
);

/** Also tells the server that a page is open; it stops soon after this ends. */
export const syncAtom = DotClient.runtime
  .atom(
    Stream.unwrap(
      DotClient.use((client) =>
        Effect.succeed(client("SyncProblems", undefined))
      )
    )
  )
  .pipe(Atom.keepAlive);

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
      const state = decisions[id] ?? item.state;
      return { id, item: { ...item, state }, type: "item" };
    })
  ),
  ...overview.otherApps.map((name): Entry => ({
    id: `other ${name}`,
    name,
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
export const groupsAtom = Atom.map(itemsAtom, toGroups);
export const missingAtom = Atom.map(itemsAtom, (items) =>
  items.filter((item) => item.state === "missing")
);

/** The pages in the sidebar. A kind is the list of that kind. */
export type Page = "today" | "machines" | "files" | "other" | Kind;
export const pageAtom = Atom.make<Page>("today").pipe(Atom.keepAlive);
export const searchAtom = Atom.make("").pipe(Atom.keepAlive);

const isOnPage = (entry: Entry, page: Page) => {
  switch (entry.type) {
    case "item": {
      return entry.item.kind === page;
    }
    case "file": {
      return page === "files";
    }
    case "other": {
      return page === "other";
    }
    default: {
      return entry satisfies never;
    }
  }
};

export const pageEntriesAtom = Atom.family((page: Page) =>
  Atom.map(entriesAtom, (entries) =>
    entries.filter((entry) => isOnPage(entry, page))
  )
);

const searchText = (entry: Entry) =>
  entry.type === "item"
    ? `${entry.item.title} ${entry.item.name} ${entry.item.about} ${entry.item.note}`
    : entryName(entry);

/** Names that start with the search come first, then other names, then descriptions. */
export const foundAtom = Atom.make((get): readonly Entry[] => {
  const search = get(searchAtom).trim().toLowerCase();
  const rank = (entry: Entry) => {
    const name = entryName(entry).toLowerCase();
    if (name.startsWith(search)) {
      return 0;
    }
    return name.includes(search) ? 1 : 2;
  };
  return get(entriesAtom)
    .filter((entry) => searchText(entry).toLowerCase().includes(search))
    .toSorted((a, b) => rank(a) - rank(b));
});

/** The entry the side panel shows. */
export const openIdAtom = Atom.make<string | undefined>(undefined).pipe(
  Atom.keepAlive
);
export const openEntryAtom = Atom.make((get) => {
  const id = get(openIdAtom);
  return get(entriesAtom).find((entry) => entry.id === id);
});

export const keepAtom = DotClient.mutation("Keep");
export const ignoreAtom = DotClient.mutation("Ignore");
export const undoAtom = DotClient.mutation("Undo");
export const shareAtom = DotClient.mutation("SharePort");
export const stopSharingAtom = DotClient.mutation("StopSharing");

export interface LogLine {
  readonly text: string;
  readonly type: "command" | "output" | "failure";
}
export interface SetupLog {
  readonly failed: readonly string[];
  readonly finished: boolean;
  readonly lines: readonly LogLine[];
}
export const emptyLog: SetupLog = { failed: [], finished: false, lines: [] };
const maxLines = 500;

export const addToLog = (log: SetupLog, event: SetupEvent): SetupLog => {
  const withLine = (type: LogLine["type"], text: string): SetupLog => ({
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

export const installAtom = DotClient.runtime
  .fn(
    () =>
      Stream.unwrap(
        DotClient.use((client) => Effect.succeed(client("Install", undefined)))
      ).pipe(Stream.scan(() => emptyLog, addToLog)),
    { reactivityKeys: [...overviewKeys, ...networkKeys] }
  )
  .pipe(Atom.keepAlive);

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
