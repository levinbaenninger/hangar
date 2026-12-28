import { useAtomSet, useAtomValue } from "@effect/atom-solid";
import { For, Show, createMemo } from "solid-js";

import type { ItemState } from "../shared/domain.ts";
import { Badge } from "./components/ui/badge.tsx";
import { Button } from "./components/ui/button.tsx";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "./components/ui/item.tsx";
import { useDecide } from "./decide.ts";
import type { ItemEntry } from "./decide.ts";
import {
  clickedAtom,
  entryAbout,
  entryName,
  searchAtom,
  selectedAtom,
  viewAtom,
  visibleAtom,
} from "./state.ts";
import type { Entry } from "./state.ts";

const marks: Partial<Record<ItemState, string>> = {
  ignored: "Ignored",
  missing: "Missing",
  unlisted: "Undecided",
};

const markOf = (entry: Entry) =>
  entry.type === "item" ? marks[entry.item.state] : undefined;

/** Arrow keys move through the rows and select them. */
const moveFocus = (event: KeyboardEvent) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  const row = event.currentTarget;
  if (step === undefined || !(row instanceof HTMLElement)) {
    return;
  }
  const rows = [...document.querySelectorAll<HTMLElement>("nav [data-row]")];
  const next = rows[rows.indexOf(row) + step];
  if (next) {
    event.preventDefault();
    next.focus();
    next.click();
  }
};

const Row = (props: { readonly entry: Entry; readonly onOpen: () => void }) => {
  const selected = useAtomValue(() => selectedAtom);
  const view = useAtomValue(() => viewAtom);
  const click = useAtomSet(() => clickedAtom);
  const isSelected = () => selected()?.id === props.entry.id;
  return (
    <li>
      <Item
        as="button"
        type="button"
        size="xs"
        data-row={props.entry.id}
        onKeyDown={moveFocus}
        aria-current={isSelected() ? "true" : undefined}
        class="hover:bg-muted aria-[current=true]:bg-accent text-left"
        onClick={() => {
          click(props.entry.id);
          props.onOpen();
        }}
      >
        <ItemContent class="min-w-0">
          <ItemTitle class="block max-w-full truncate">
            {entryName(props.entry)}
          </ItemTitle>
          <Show when={entryAbout(props.entry)}>
            {(about) => (
              <ItemDescription class="line-clamp-1">{about()}</ItemDescription>
            )}
          </Show>
        </ItemContent>
        <Show when={view() === "all" && markOf(props.entry)}>
          {(mark) => (
            <Badge variant={mark() === "Missing" ? "destructive" : "outline"}>
              {mark()}
            </Badge>
          )}
        </Show>
      </Item>
    </li>
  );
};

const GroupHeader = (props: {
  readonly name: string;
  readonly entries: readonly Entry[];
}) => {
  const view = useAtomValue(() => viewAtom);
  const search = useAtomValue(() => searchAtom);
  const decide = useDecide();
  const items = createMemo(() =>
    props.entries.filter((entry): entry is ItemEntry => entry.type === "item")
  );
  const canDecideAll = () =>
    view() === "decide" && search() === "" && items().length > 1;
  const canKeepAll = () =>
    items().every((entry) => typeof entry.item.keep !== "string");
  return (
    <div class="flex min-h-9 flex-wrap items-center gap-1 px-2.5">
      <h2 class="mr-auto text-sm font-medium">
        {props.name}{" "}
        <span class="text-muted-foreground font-normal tabular-nums">
          {props.entries.length}
        </span>
      </h2>
      <Show when={canDecideAll()}>
        <Show when={canKeepAll()}>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              decide(items(), "keep");
            }}
          >
            Keep all
          </Button>
        </Show>
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            decide(items(), "ignore");
          }}
        >
          Ignore all
        </Button>
      </Show>
    </div>
  );
};

export const EntryList = (props: { readonly onOpen: () => void }) => {
  const visible = useAtomValue(() => visibleAtom);
  const groups = createMemo(() => {
    const all = Map.groupBy(visible(), (entry) => entry.group);
    return [...all].map(([name, entries]) => ({ entries, name }));
  });
  return (
    <nav
      aria-label="Items"
      class="grid grid-cols-[minmax(0,1fr)] content-start gap-5 pb-6"
    >
      <For each={groups()} keyed={(group) => group.name}>
        {(group) => (
          <section aria-label={group().name}>
            <GroupHeader name={group().name} entries={group().entries} />
            <ul class="grid grid-cols-[minmax(0,1fr)]">
              <For each={group().entries} keyed={(entry) => entry.id}>
                {(entry) => <Row entry={entry()} onOpen={props.onOpen} />}
              </For>
            </ul>
          </section>
        )}
      </For>
    </nav>
  );
};
