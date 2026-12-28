import { useAtomSet, useAtomValue } from "@effect/atom-solid";
import { For, Show } from "solid-js";

import type { ItemState } from "../shared/domain.ts";
import { kindTitles } from "../shared/domain.ts";
import { firstSentence, singular } from "../shared/groups.ts";
import { Badge } from "./components/ui/badge.tsx";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "./components/ui/item.tsx";
import { EntryIcon } from "./entry-icon.tsx";
import { PageShell } from "./page.tsx";
import {
  entryName,
  foundAtom,
  ifType,
  openIdAtom,
  pageEntriesAtom,
  searchAtom,
} from "./state.ts";
import type { Entry, Page } from "./state.ts";

const marks: Partial<Record<ItemState, string>> = {
  ignored: "Ignored",
  missing: "Missing",
  unlisted: "Undecided",
};

const pageOf = (entry: Entry): Page => {
  if (entry.type === "item") {
    return entry.item.kind;
  }
  return entry.type === "file" ? "files" : "other";
};

const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });

const about = (entry: Entry, isSearch: boolean) => {
  if (entry.type === "item") {
    const { kind, note } = entry.item;
    const text = firstSentence(entry.item.about) || note;
    return isSearch ? `${singular[kind]}${text && `. ${text}`}` : text;
  }
  if (entry.type === "file") {
    const { changedAt, type } = entry.file;
    const kind = type === "folder" ? "Folder" : "Not on this machine";
    return changedAt === null ? kind : `Changed ${date.format(changedAt)}`;
  }
  return isSearch ? "App" : "";
};

/** Arrow keys move through the rows. */
const moveFocus = (event: KeyboardEvent) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  const row = event.currentTarget;
  if (step === undefined || !(row instanceof HTMLElement)) {
    return;
  }
  const rows = [...document.querySelectorAll<HTMLElement>("[data-row]")];
  const next = rows[rows.indexOf(row) + step];
  if (next) {
    event.preventDefault();
    next.focus();
  }
};

const Row = (props: { readonly entry: Entry; readonly isSearch: boolean }) => {
  const open = useAtomSet(() => openIdAtom);
  const mark = () => {
    const item = ifType(props.entry, "item")?.item;
    return item && marks[item.state];
  };
  return (
    <li>
      <Item
        as="button"
        type="button"
        size="xs"
        data-row={props.entry.id}
        class="hover:bg-muted flex-nowrap gap-3 text-left"
        onKeyDown={moveFocus}
        onClick={() => {
          open(props.entry.id);
        }}
      >
        <EntryIcon id={props.entry.id} page={pageOf(props.entry)} />
        <ItemContent class="min-w-0">
          <ItemTitle class="block max-w-full truncate">
            {entryName(props.entry)}
          </ItemTitle>
          <Show when={about(props.entry, props.isSearch)}>
            {(text) => (
              <ItemDescription class="line-clamp-1">{text()}</ItemDescription>
            )}
          </Show>
        </ItemContent>
        <Show when={mark()}>
          {(text) => (
            <Badge variant={text() === "Missing" ? "destructive" : "outline"}>
              {text()}
            </Badge>
          )}
        </Show>
      </Item>
    </li>
  );
};

const Rows = (props: {
  readonly entries: readonly Entry[];
  readonly isSearch?: boolean;
}) => (
  <ul class="-mx-2.5 grid grid-cols-[minmax(0,1fr)] gap-0.5">
    <For each={props.entries} keyed={(entry) => entry.id}>
      {(entry) => <Row entry={entry()} isSearch={props.isSearch ?? false} />}
    </For>
  </ul>
);

const abouts: Partial<Record<Page, string>> = {
  files:
    "Edit these directly. Every change is saved and pushed within a few minutes, so keep passwords and keys out of them.",
  other:
    "From the App Store, from Apple or a download. Install and remove these yourself.",
};

const titles: Partial<Record<Page, string>> = {
  ...kindTitles,
  files: "Tracked files",
  other: "Other apps",
};

export const ListPage = (props: { readonly page: Page }) => {
  const entries = useAtomValue(() => pageEntriesAtom(props.page));
  return (
    <PageShell
      title={titles[props.page] ?? ""}
      about={
        abouts[props.page] ??
        `${entries().length} on this machine or on your list`
      }
    >
      <Rows entries={entries()} />
    </PageShell>
  );
};

export const SearchPage = () => {
  const found = useAtomValue(() => foundAtom);
  const search = useAtomValue(() => searchAtom);
  return (
    <PageShell
      title={
        found().length === 0
          ? `No match for "${search()}"`
          : `Results for "${search()}"`
      }
      about={
        found().length === 0 ? "Try another word." : `${found().length} found`
      }
    >
      <Rows entries={found()} isSearch />
    </PageShell>
  );
};
