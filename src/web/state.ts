import { Effect, Layer, Option, Stream } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { AsyncResult, Atom, AtomRpc } from "effect/reactivity";
import { RpcClient, RpcSerialization } from "effect/rpc";

import { kindTitles } from "../shared/domain.ts";
import type {
  Item,
  ItemKey,
  ItemState,
  Overview,
  SetupEvent,
  TrackedFile,
} from "../shared/domain.ts";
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

/** Everything that can be selected in the list. */
export type Entry =
  | {
      readonly type: "item";
      readonly id: string;
      readonly group: string;
      readonly item: Item;
    }
  | {
      readonly type: "file";
      readonly id: string;
      readonly group: string;
      readonly file: TrackedFile;
    }
  | {
      readonly type: "other";
      readonly id: string;
      readonly group: string;
      readonly name: string;
    };

export const itemId = ({ kind, name }: ItemKey) => `${kind} ${name}`;

export const entryName = (entry: Entry) => {
  switch (entry.type) {
    case "item": {
      return entry.item.name;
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

export const entryAbout = (entry: Entry) =>
  entry.type === "item" ? entry.item.about || entry.item.note : "";

/** Calls that change something name this key, so the overview is loaded again. */
export const overviewKeys = ["overview"];

export const overviewAtom = DotClient.query("Overview", undefined, {
  reactivityKeys: overviewKeys,
}).pipe(Atom.keepAlive);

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
      return {
        group: kindTitles[section.kind],
        id,
        item: { ...item, state },
        type: "item",
      };
    })
  ),
  ...overview.files.map((file): Entry => ({
    file,
    group: "Files",
    id: `file ${file.path}`,
    type: "file",
  })),
  ...overview.otherApps.map((name): Entry => ({
    group: "Other apps",
    id: `other ${name}`,
    name,
    type: "other",
  })),
];

export const entriesAtom = Atom.make((get): readonly Entry[] =>
  Option.match(AsyncResult.value(get(overviewAtom)), {
    onNone: () => [],
    onSome: (overview) => toEntries(overview, get(decisionsAtom)),
  })
);

export type View = "decide" | "all" | "files";
export const viewAtom = Atom.make<View>("decide").pipe(Atom.keepAlive);
export const searchAtom = Atom.make("").pipe(Atom.keepAlive);

export const inView = (entry: Entry, view: View) => {
  switch (view) {
    case "decide": {
      return entry.type === "item" && entry.item.state === "unlisted";
    }
    case "files": {
      return entry.type === "file";
    }
    case "all": {
      return entry.type !== "file";
    }
    default: {
      return view satisfies never;
    }
  }
};

const matches = (entry: Entry, search: string) =>
  `${entryName(entry)} ${entryAbout(entry)} ${entry.group}`
    .toLowerCase()
    .includes(search.trim().toLowerCase());

export const countAtom = Atom.family((view: View) =>
  Atom.map(
    entriesAtom,
    (entries) => entries.filter((entry) => inView(entry, view)).length
  )
);

export const visibleAtom = Atom.make((get): readonly Entry[] => {
  const view = get(viewAtom);
  const search = get(searchAtom);
  return get(entriesAtom).filter(
    (entry) => inView(entry, view) && matches(entry, search)
  );
});

/** What the user clicked last. It may be gone from the list by now. */
export const clickedAtom = Atom.make<string | undefined>(undefined).pipe(
  Atom.keepAlive
);

export const selectedAtom = Atom.make((get): Entry | undefined => {
  const visible = get(visibleAtom);
  const clicked = get(clickedAtom);
  return visible.find((entry) => entry.id === clicked) ?? visible[0];
});

export const missingAtom = Atom.map(entriesAtom, (entries) =>
  entries.flatMap((entry) =>
    entry.type === "item" && entry.item.state === "missing"
      ? [entry.item.name]
      : []
  )
);

export const keepAtom = DotClient.mutation("Keep");
export const ignoreAtom = DotClient.mutation("Ignore");
export const undoAtom = DotClient.mutation("Undo");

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
    { reactivityKeys: overviewKeys }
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
