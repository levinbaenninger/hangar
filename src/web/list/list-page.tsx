import { useAtomValue } from "@effect/atom-solid";
import { For, Show, createMemo } from "solid-js";

import { toBlocks } from "../../shared/browse.ts";
import type { Block, Row as Searchable } from "../../shared/browse.ts";
import type { ItemState, TrackedFile } from "../../shared/domain.ts";
import { isForOthers, profileTitle } from "../../shared/domain.ts";
import { firstSentence } from "../../shared/groups.ts";
import { EntryIcon } from "../components/entry-icon.tsx";
import type { Chip } from "../components/filter-bar.tsx";
import { IconButton } from "../components/icon-button.tsx";
import { PageLayout } from "../components/page-layout.tsx";
import { Rows } from "../components/rows.tsx";
import { Section } from "../components/section.tsx";
import { Badge } from "../components/ui/badge.tsx";
import { Button } from "../components/ui/button.tsx";
import { Item, ItemContent } from "../components/ui/item.tsx";
import { useFilter, usePanel } from "../state/address.ts";
import { entryName, ifType, isAway, pageOf } from "../state/entries.ts";
import type { Entry } from "../state/entries.ts";
import { pageEntriesAtom } from "../state/overview.ts";
import { pageTitles } from "../state/pages.ts";
import type { Page } from "../state/pages.ts";
import { movePlan, removePlan } from "../tasks/plans.ts";
import { useStart } from "../tasks/start.ts";

const marks: Partial<Record<ItemState, string>> = {
  ignored: "Ignored",
  missing: "Missing",
  unlisted: "Undecided",
};

const notHere = "Not for this machine";

const itemChips: Record<ItemState, string> = {
  away: notHere,
  elsewhere: notHere,
  ignored: "Ignored",
  included: "Included",
  listed: "On your list",
  missing: "Missing",
  unlisted: "Undecided",
};

const fileChips: Record<TrackedFile["type"], string> = {
  absent: "Not here",
  file: "Files",
  folder: "Folders",
};

const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });

const about = (entry: Entry) => {
  if (entry.type === "item") {
    return firstSentence(entry.item.about) || entry.item.note;
  }
  if (entry.type === "file") {
    const { changedAt, type } = entry.file;
    if (isAway(entry)) {
      return "";
    }
    const kind = type === "folder" ? "Folder" : "Not on this machine";
    return changedAt === null ? kind : date.format(changedAt);
  }
  const { cask } = entry.app;
  return cask?.hurdle ?? firstSentence(cask?.about ?? "");
};

const movable = "Can move to Homebrew";

/** Where an app stands that Homebrew did not install. */
const appChip = ({ app }: Extract<Entry, { readonly type: "other" }>) => {
  if (app.cask === null) {
    return app.isFromStore ? "Only in the App Store" : "Not in Homebrew";
  }
  if (app.cask.hurdle !== null) {
    return "Can't move";
  }
  return app.cask.needsTerminal ? "Move in a terminal" : movable;
};

/** The words of the chip an entry belongs to, which are its id too. */
const chipOf = (entry: Entry) => {
  switch (entry.type) {
    case "item": {
      const { profile, state } = entry.item;
      return state === "listed" && profile !== null
        ? profileTitle(profile)
        : itemChips[state];
    }
    case "file": {
      return isAway(entry) ? notHere : fileChips[entry.file.type];
    }
    case "other": {
      return appChip(entry);
    }
    default: {
      return entry satisfies never;
    }
  }
};

const chipOrder = [
  itemChips.unlisted,
  itemChips.missing,
  itemChips.listed,
  itemChips.ignored,
  itemChips.included,
  fileChips.file,
  fileChips.folder,
  fileChips.absent,
  notHere,
  movable,
  "Move in a terminal",
  "Can't move",
  "Only in the App Store",
  "Not in Homebrew",
];

const toChips = (entries: readonly Entry[]) => {
  const byChip = Map.groupBy(entries, chipOf);
  const profiles = [...byChip.keys()].filter(
    (label) => !chipOrder.includes(label)
  );
  const labels: Record<string, string> = {
    [movable]: "Can move",
    ...(profiles.length > 0 && { [itemChips.listed]: "Every machine" }),
  };
  return [...chipOrder, ...profiles.toSorted()].map((label): Chip => ({
    count: byChip.get(label)?.length ?? 0,
    id: label,
    label: labels[label] ?? label,
  }));
};

const originOf = (entry: Entry) => {
  switch (entry.type) {
    case "item": {
      return entry.item.origin;
    }
    case "file": {
      return entry.file.origin;
    }
    case "other": {
      return appChip(entry);
    }
    default: {
      return entry satisfies never;
    }
  }
};

type EntryRow = Searchable & { readonly entry: Entry };

const toRow = (entry: Entry): EntryRow => ({
  entry,
  origin: originOf(entry),
  title: entryName(entry),
  words:
    entry.type === "item"
      ? `${entry.item.name} ${entry.item.about} ${entry.item.note} ${entry.item.only}`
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
  /** Which machines it is for, where this is not already plain. */
  const only = () => {
    if (props.entry.type === "file") {
      return props.entry.file.only;
    }
    const item = ifType(props.entry, "item")?.item;
    return item && (isForOthers(item.state) || item.profile !== null)
      ? item.only
      : "";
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
        <span class={isAway(props.entry) ? "opacity-50 grayscale" : ""}>
          <EntryIcon id={props.entry.id} page={pageOf(props.entry)} />
        </span>
        <ItemContent class="min-w-0 sm:flex-row sm:items-baseline sm:gap-2.5!">
          <span
            class={[
              "truncate sm:shrink-0",
              isAway(props.entry) ? "text-muted-foreground" : "font-medium",
            ]}
          >
            {entryName(props.entry)}
          </span>
          <Show when={about(props.entry)}>
            {(text) => (
              <span class="text-muted-foreground truncate">{text()}</span>
            )}
          </Show>
        </ItemContent>
        <Show when={only()}>
          {(text) => <Badge variant="secondary">{text()}</Badge>}
        </Show>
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
            start(
              movePlan(
                props.block.rows.flatMap(({ entry }) =>
                  entry.type === "other" ? [entry.app] : []
                )
              )
            );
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

/** A long group that needs nothing from anybody starts out closed. */
const startsClosed = (block: Block<EntryRow>) =>
  block.rows.length > 12 &&
  block.rows.every(
    ({ entry }) => entry.type === "item" && entry.item.state === "included"
  );

const EntryRows = (props: { readonly rows: readonly EntryRow[] }) => (
  <Rows>
    <For each={props.rows} keyed={(row) => row.entry.id}>
      {(row) => <Row entry={row().entry} />}
    </For>
  </Rows>
);

export const ListPage = (props: { readonly page: Page }) => {
  const entries = useAtomValue(() => pageEntriesAtom(props.page));
  const filter = useFilter();
  const blocks = createMemo(() =>
    // Groups come from the whole list, so filtering doesn't move things around.
    toBlocks(
      entries().map(toRow),
      chipOrder,
      // Skills are grouped by repo, and one skill makes no group.
      () => props.page !== "skill"
    )
      .map((block) => ({
        ...block,
        rows: block.rows.filter(({ entry, origin, title, words }) =>
          filter.isShown(chipOf(entry), title, origin, words)
        ),
      }))
      .filter(({ rows }) => rows.length > 0)
  );
  return (
    <PageLayout
      title={pageTitles[props.page]}
      chips={toChips(entries())}
      isEmpty={blocks().length === 0}
    >
      <For each={blocks()} keyed={({ title }) => title}>
        {(block) => (
          <Show
            when={block().title !== ""}
            fallback={<EntryRows rows={block().rows} />}
          >
            <Section
              title={block().title}
              count={block().rows.length}
              startsClosed={startsClosed(block())}
              actions={<BlockAction block={block()} />}
            >
              <EntryRows rows={block().rows} />
            </Section>
          </Show>
        )}
      </For>
    </PageLayout>
  );
};
