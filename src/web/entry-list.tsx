import { useAtomSet, useAtomValue } from "@effect/atom-solid";
import { For, Show } from "solid-js";

import type { ItemState } from "../shared/domain.ts";
import { firstSentence } from "../shared/groups.ts";
import { Badge } from "./components/ui/badge.tsx";
import { Item, ItemContent } from "./components/ui/item.tsx";
import { EntryIcon } from "./entry-icon.tsx";
import {
  entryName,
  ifType,
  openIdAtom,
  pageEntriesAtom,
  pageTitles,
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

const about = (entry: Entry) => {
  if (entry.type === "item") {
    return firstSentence(entry.item.about) || entry.item.note;
  }
  if (entry.type === "file") {
    const { changedAt, type } = entry.file;
    const kind = type === "folder" ? "Folder" : "Not on this machine";
    return changedAt === null ? kind : date.format(changedAt);
  }
  return "";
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

const Row = (props: { readonly entry: Entry }) => {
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
        class="hover:bg-muted/50 flex-nowrap gap-3 py-1.5 text-left"
        onKeyDown={moveFocus}
        onClick={() => {
          open(props.entry.id);
        }}
      >
        <EntryIcon id={props.entry.id} page={pageOf(props.entry)} />
        <ItemContent class="min-w-0 sm:flex-row sm:items-baseline sm:gap-2.5!">
          <span class="truncate font-medium sm:shrink-0">
            {entryName(props.entry)}
          </span>
          <Show when={about(props.entry)}>
            {(text) => (
              <span class="text-muted-foreground truncate">{text()}</span>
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

export const ListPage = (props: { readonly page: Page }) => {
  const entries = useAtomValue(() => pageEntriesAtom(props.page));
  return (
    <>
      <h1 class="sr-only">{pageTitles[props.page]}</h1>
      <ul class="-mx-2.5 grid grid-cols-[minmax(0,1fr)]">
        <For each={entries()} keyed={(entry) => entry.id}>
          {(entry) => <Row entry={entry()} />}
        </For>
      </ul>
    </>
  );
};
