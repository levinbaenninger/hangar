import { Show } from "solid-js";

import { EntryIcon } from "../components/entry-icon.tsx";
import { pageRows } from "../components/rows.tsx";
import { Badge } from "../components/ui/badge.tsx";
import { Item, ItemContent } from "../components/ui/item.tsx";
import { usePanel } from "../state/address.ts";
import { stateTitles, entryName, isAway, pageOf } from "../state/entries.ts";
import type { Entry } from "../state/entries.ts";
import { machinesOf, markOf, aboutEntry } from "./rows.ts";

/** Arrow keys move through the rows. */
const moveFocus = (event: KeyboardEvent) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  const row = event.currentTarget;
  if (step === undefined || !(row instanceof HTMLElement)) {
    return;
  }
  const rows = pageRows();
  const next = rows[rows.indexOf(row) + step];
  if (next) {
    event.preventDefault();
    next.focus();
  }
};

export const EntryRow = (props: { readonly entry: Entry }) => {
  const panel = usePanel();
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
          <Show when={aboutEntry(props.entry)}>
            {(text) => (
              <span class="text-muted-foreground truncate">{text()}</span>
            )}
          </Show>
        </ItemContent>
        <Show when={machinesOf(props.entry)}>
          {(text) => <Badge variant="secondary">{text()}</Badge>}
        </Show>
        <Show when={markOf(props.entry)}>
          {(text) => (
            <Badge
              variant={
                text() === stateTitles.missing ? "destructive" : "outline"
              }
            >
              {text()}
            </Badge>
          )}
        </Show>
      </Item>
    </li>
  );
};
