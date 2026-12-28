import { useAtomValue } from "@effect/atom-solid";
import { useSearchParams } from "@solidjs/router";
import { For, Show, createMemo, createSignal, onSettled } from "solid-js";

import { matches, toBlocks } from "../shared/browse.ts";
import type { Block, Row as Searchable } from "../shared/browse.ts";
import type { ItemState } from "../shared/domain.ts";
import { firstSentence } from "../shared/groups.ts";
import { Badge } from "./components/ui/badge.tsx";
import { Button } from "./components/ui/button.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "./components/ui/input-group.tsx";
import { Item, ItemContent } from "./components/ui/item.tsx";
import { Kbd } from "./components/ui/kbd.tsx";
import { EntryIcon } from "./entry-icon.tsx";
import { Icon } from "./icons.tsx";
import { usePanel } from "./panel.ts";
import { movePlan, removePlan, useStart } from "./plans.ts";
import {
  entryName,
  ifType,
  pageEntriesAtom,
  pageOf,
  pageTitles,
} from "./state.ts";
import type { Entry, Page } from "./state.ts";
import { IconButton } from "./tips.tsx";

const marks: Partial<Record<ItemState, string>> = {
  ignored: "Ignored",
  missing: "Missing",
  unlisted: "Undecided",
};

const filters: readonly (readonly [ItemState, string])[] = [
  ["unlisted", "Undecided"],
  ["missing", "Missing"],
  ["listed", "On your list"],
  ["ignored", "Ignored"],
  ["included", "Included"],
];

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
  return entry.app.cask?.about ?? "";
};

const movable = "Can move to Homebrew";
const canMove = (entry: Entry) =>
  entry.type === "other" && entry.app.cask?.hurdle === null;

const originOf = (entry: Entry) => {
  if (entry.type === "item") {
    return entry.item.origin;
  }
  if (entry.type === "file") {
    return "";
  }
  if (canMove(entry)) {
    return movable;
  }
  return entry.app.isFromStore ? "App Store" : "";
};

type EntryRow = Searchable & { readonly entry: Entry };

const toRow = (entry: Entry): EntryRow => ({
  entry,
  origin: originOf(entry),
  title: entryName(entry),
  words:
    entry.type === "item"
      ? `${entry.item.name} ${entry.item.about} ${entry.item.note}`
      : about(entry),
});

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
  const panel = usePanel();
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
          panel.show(props.entry.id);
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

/** What can be done with a whole group at once. */
const BlockAction = (props: { readonly block: Block<EntryRow> }) => {
  const start = useStart();
  const removable = () =>
    props.block.rows.flatMap(({ entry }) =>
      entry.type === "item" &&
      entry.item.kind === "skill" &&
      entry.item.remove !== null
        ? [entry.item]
        : []
    );
  const isRepo = () => props.block.title.includes("/");
  return (
    <>
      <Show when={props.block.title === movable}>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            start(movePlan(props.block.rows.map(({ title }) => title)));
          }}
        >
          Move all
        </Button>
      </Show>
      <Show when={isRepo() && removable().length > 0}>
        <IconButton
          icon="trash"
          label={`Uninstall all from ${props.block.title}`}
          onClick={() => {
            start(removePlan(removable(), props.block.title));
          }}
        />
      </Show>
    </>
  );
};

const Rows = (props: { readonly rows: readonly EntryRow[] }) => (
  <ul class="-mx-2.5 grid grid-cols-[minmax(0,1fr)]">
    <For each={props.rows} keyed={(row) => row.entry.id}>
      {(row) => <Row entry={row().entry} />}
    </For>
  </ul>
);

/** A long group that needs nothing from anybody starts out closed. */
const startsClosed = (block: Block<EntryRow>) =>
  block.rows.length > 12 &&
  block.rows.every(
    ({ entry }) => entry.type === "item" && entry.item.state === "included"
  );

const BlockPart = (props: {
  readonly block: Block<EntryRow>;
  readonly isSearching: boolean;
}) => {
  const [choice, setChoice] = createSignal<boolean | undefined>(undefined);
  const isOpen = () =>
    props.isSearching || (choice() ?? !startsClosed(props.block));
  return (
    <section
      class="grid grid-cols-[minmax(0,1fr)] gap-1"
      aria-label={props.block.title}
    >
      <div class="flex min-h-8 items-center gap-2">
        <h2 class="min-w-0">
          <button
            type="button"
            class="focus-visible:ring-ring/50 flex max-w-full items-center gap-1.5 rounded-sm font-medium outline-none focus-visible:ring-[3px]"
            aria-expanded={isOpen() ? "true" : "false"}
            onClick={() => {
              setChoice(!isOpen());
            }}
          >
            <span class="truncate">{props.block.title}</span>
            <span class="text-muted-foreground font-normal tabular-nums">
              {props.block.rows.length}
            </span>
            <Icon
              name="chevron"
              class={[
                "text-muted-foreground size-3.5 shrink-0 transition-transform motion-reduce:transition-none",
                { "rotate-90": isOpen() },
              ]}
            />
          </button>
        </h2>
        <div class="ml-auto flex items-center">
          <BlockAction block={props.block} />
        </div>
      </div>
      <Show when={isOpen()}>
        <Rows rows={props.block.rows} />
      </Show>
    </section>
  );
};

const FilterButton = (props: {
  readonly label: string;
  readonly count: number;
  readonly isActive: boolean;
  readonly onClick: () => void;
}) => (
  <Button
    size="sm"
    variant={props.isActive ? "secondary" : "ghost"}
    class={props.isActive ? "" : "text-muted-foreground"}
    aria-pressed={props.isActive ? "true" : "false"}
    onClick={() => {
      props.onClick();
    }}
  >
    {props.label}
    <span class="text-muted-foreground font-normal tabular-nums">
      {props.count}
    </span>
  </Button>
);

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  target.matches("input, textarea, select, [contenteditable]");

const FilterBar = (props: {
  readonly entries: readonly Entry[];
  readonly text: string;
  readonly state: string;
  readonly onText: (text: string) => void;
  readonly onState: (state: string) => void;
}) => {
  let input: HTMLInputElement | undefined;
  const counts = createMemo(() =>
    filters
      .map(([state, label]) => ({
        count: props.entries.filter(
          (entry) => entry.type === "item" && entry.item.state === state
        ).length,
        label,
        state,
      }))
      .filter(({ count, state }) => count > 0 || state === props.state)
  );
  const focus = (event: KeyboardEvent) => {
    const isPlain = !(event.metaKey || event.ctrlKey || event.altKey);
    if (event.key === "/" && isPlain && !isTyping(event.target)) {
      event.preventDefault();
      input?.focus();
    }
  };
  onSettled(() => {
    addEventListener("keydown", focus);
    return () => {
      removeEventListener("keydown", focus);
    };
  });
  return (
    <div class="grid gap-2">
      <InputGroup>
        <InputGroupAddon>
          <Icon name="search" class="size-4" />
        </InputGroupAddon>
        <InputGroupInput
          ref={(element: HTMLInputElement) => {
            input = element;
          }}
          aria-label="Filter"
          placeholder="Filter"
          value={props.text}
          onValueChange={(text: string) => {
            props.onText(text);
          }}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key === "Escape") {
              props.onText("");
            }
          }}
        />
        <InputGroupAddon align="inline-end">
          <Kbd>/</Kbd>
        </InputGroupAddon>
      </InputGroup>
      <Show when={counts().length > 1 || props.state !== ""}>
        <fieldset class="-mx-1 flex flex-wrap gap-0.5">
          <legend class="sr-only">Show only</legend>
          <FilterButton
            label="All"
            count={props.entries.length}
            isActive={props.state === ""}
            onClick={() => {
              props.onState("");
            }}
          />
          <For each={counts()} keyed={({ state }) => state}>
            {(filter) => (
              <FilterButton
                label={filter().label}
                count={filter().count}
                isActive={props.state === filter().state}
                onClick={() => {
                  props.onState(
                    props.state === filter().state ? "" : filter().state
                  );
                }}
              />
            )}
          </For>
        </fieldset>
      </Show>
    </div>
  );
};

const text = (value: string | readonly string[] | undefined) =>
  typeof value === "string" ? value : "";

/** Below this, a list is read faster than it is filtered. */
const worthFiltering = 8;

export const ListPage = (props: { readonly page: Page }) => {
  const entries = useAtomValue(() => pageEntriesAtom(props.page));
  const [search, setSearch] = useSearchParams();
  const query = () => text(search.q).trim();
  const state = () => text(search.state);
  const isFiltered = () => query() !== "" || state() !== "";
  const isWanted = (entry: Entry) =>
    state() === "" || (entry.type === "item" && entry.item.state === state());
  const blocks = createMemo(() =>
    // Groups come from the whole list, so filtering doesn't move things around.
    toBlocks(entries().map(toRow), movable)
      .map((block) => ({
        ...block,
        rows: block.rows.filter(
          (row) => isWanted(row.entry) && matches(row, query())
        ),
      }))
      .filter(({ rows }) => rows.length > 0)
  );
  return (
    <div class="grid grid-cols-[minmax(0,1fr)] gap-6">
      <h1 class="sr-only">{pageTitles[props.page]}</h1>
      <Show when={entries().length >= worthFiltering || isFiltered()}>
        <FilterBar
          entries={entries()}
          text={text(search.q)}
          state={state()}
          onText={(q) => {
            setSearch({ q }, { replace: true });
          }}
          onState={(next) => {
            setSearch({ state: next }, { replace: true });
          }}
        />
      </Show>
      <For each={blocks()} keyed={({ title }) => title}>
        {(block) => (
          <Show
            when={block().title !== ""}
            fallback={<Rows rows={block().rows} />}
          >
            <BlockPart block={block()} isSearching={isFiltered()} />
          </Show>
        )}
      </For>
      <Show when={blocks().length === 0}>
        <p class="text-muted-foreground py-8 text-center">
          {isFiltered() ? "Nothing matches" : "Nothing here"}
        </p>
      </Show>
    </div>
  );
};
