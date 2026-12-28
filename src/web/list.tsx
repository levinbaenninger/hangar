import { useSearchParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { For, Show, createSignal, onSettled } from "solid-js";

import { matches } from "../shared/browse.ts";
import { Button } from "./components/ui/button.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "./components/ui/input-group.tsx";
import { Item, ItemActions, ItemContent } from "./components/ui/item.tsx";
import { Kbd } from "./components/ui/kbd.tsx";
import { Icon } from "./icons.tsx";

const text = (value: string | readonly string[] | undefined) =>
  typeof value === "string" ? value : "";

/** What a page is narrowed down to. It is part of the address. */
export const useFilter = () => {
  const [search, setSearch] = useSearchParams();
  const query = () => text(search.q).trim();
  const only = () => text(search.only);
  return {
    /** The chosen chip, or empty for all. */
    only,
    /** Whether something shows: its chip is chosen, and every word is in it. */
    isShown: (chip: string, ...words: readonly string[]) =>
      (only() === "" || only() === chip) &&
      matches({ origin: "", title: "", words: words.join(" ") }, query()),
    isActive: () => query() !== "" || only() !== "",
    setOnly: (chip: string) => {
      setSearch({ only: chip }, { replace: true });
    },
    setText: (q: string) => {
      setSearch({ q }, { replace: true });
    },
    text: () => text(search.q),
  };
};

export interface Chip {
  readonly id: string;
  readonly label: string;
  readonly count: number;
}

const ChipButton = (props: {
  readonly chip: Chip;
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
    {props.chip.label}
    <span class="text-muted-foreground font-normal tabular-nums">
      {props.chip.count}
    </span>
  </Button>
);

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  target.matches("input, textarea, select, [contenteditable]");

const FilterBar = (props: { readonly chips: readonly Chip[] }) => {
  const filter = useFilter();
  let input: HTMLInputElement | undefined;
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
  const all = (): Chip => ({
    count: props.chips.reduce((sum, { count }) => sum + count, 0),
    id: "",
    label: "All",
  });
  const shown = () => [
    all(),
    ...props.chips.filter(({ count, id }) => count > 0 || id === filter.only()),
  ];
  /** With a single kind of thing, every choice would show the same. */
  const isUseful = () => shown().length > 2 || filter.only() !== "";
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
          value={filter.text()}
          onValueChange={filter.setText}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key === "Escape") {
              filter.setText("");
            }
          }}
        />
        <InputGroupAddon align="inline-end">
          <Kbd>/</Kbd>
        </InputGroupAddon>
      </InputGroup>
      <Show when={isUseful()}>
        <fieldset class="-mx-1 flex flex-wrap gap-0.5">
          <legend class="sr-only">Show only</legend>
          <For each={shown()} keyed={({ id }) => id}>
            {(chip) => (
              <ChipButton
                chip={chip()}
                isActive={filter.only() === chip().id}
                onClick={() => {
                  filter.setOnly(filter.only() === chip().id ? "" : chip().id);
                }}
              />
            )}
          </For>
        </fieldset>
      </Show>
    </div>
  );
};

/** What every page has in common: a filter on top, and lists under it. */
export const PageLayout = (props: {
  readonly title: string;
  readonly chips: readonly Chip[];
  /** Nothing is left to show, so the page says so. */
  readonly isEmpty: boolean;
  /** Shown instead when nothing was filtered out. */
  readonly empty?: JSX.Element;
  readonly children: JSX.Element;
}) => {
  const filter = useFilter();
  return (
    <div class="grid grid-cols-[minmax(0,1fr)] gap-6">
      <h1 class="sr-only">{props.title}</h1>
      <FilterBar chips={props.chips} />
      {props.children}
      <Show when={props.isEmpty}>
        <Show
          when={!filter.isActive() && props.empty}
          fallback={
            <p class="text-muted-foreground py-8 text-center">
              {filter.isActive() ? "Nothing matches" : "Nothing here"}
            </p>
          }
        >
          {props.empty}
        </Show>
      </Show>
    </div>
  );
};

/** A titled list that can be closed. A search opens it. */
export const Section = (props: {
  readonly title: string;
  readonly count: number;
  readonly startsClosed?: boolean;
  readonly help?: JSX.Element;
  readonly actions?: JSX.Element;
  readonly children: JSX.Element;
}) => {
  const filter = useFilter();
  const [choice, setChoice] = createSignal<boolean | undefined>(undefined);
  const isOpen = () =>
    filter.isActive() || (choice() ?? props.startsClosed !== true);
  return (
    <section
      class="grid grid-cols-[minmax(0,1fr)] gap-1"
      aria-label={props.title}
    >
      <div class="flex min-h-8 items-center gap-1">
        <h2 class="min-w-0">
          <button
            type="button"
            class="focus-visible:ring-ring/50 flex max-w-full items-center gap-1.5 rounded-sm font-medium outline-none focus-visible:ring-[3px]"
            aria-expanded={isOpen() ? "true" : "false"}
            onClick={() => {
              setChoice(!isOpen());
            }}
          >
            <span class="truncate">{props.title}</span>
            <span class="text-muted-foreground font-normal tabular-nums">
              {props.count}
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
        {props.help}
        <div class="ml-auto flex items-center">{props.actions}</div>
      </div>
      <Show when={isOpen()}>{props.children}</Show>
    </section>
  );
};

/** The rows of a list. They reach a little beyond the text above them. */
export const Rows = (props: { readonly children: JSX.Element }) => (
  <ul class="-mx-2.5 grid grid-cols-[minmax(0,1fr)]">{props.children}</ul>
);

/** A row with something to do at its end. */
export const ActionRow = (props: {
  readonly icon: JSX.Element;
  readonly title: JSX.Element;
  readonly about?: JSX.Element;
  /** All of the text beside the title, when it may not fit. */
  readonly hint?: string | undefined;
  readonly children?: JSX.Element;
}) => (
  <Item
    size="xs"
    class="hover:bg-muted/50 focus-within:bg-muted/50 gap-3 px-2.5 py-1.5 sm:flex-nowrap"
  >
    {props.icon}
    <ItemContent class="min-w-0 max-sm:basis-32 sm:flex-row sm:items-baseline sm:gap-2.5!">
      <span class="font-medium sm:shrink-0">{props.title}</span>
      <Show when={props.about}>
        <span class="text-muted-foreground truncate" title={props.hint}>
          {props.about}
        </span>
      </Show>
    </ItemContent>
    <ItemActions class="shrink-0 gap-1">{props.children}</ItemActions>
  </Item>
);

/** A picture for rows that are no entry of a list. */
export const RowIcon = (props: {
  readonly name: Parameters<typeof Icon>[0]["name"];
  readonly look?: "warning" | "on" | "plain";
}) => (
  <span
    class={[
      "grid size-8 shrink-0 place-items-center rounded-lg",
      {
        "bg-muted text-muted-foreground":
          props.look === undefined || props.look === "plain",
        "bg-primary/15 text-primary": props.look === "on",
        "bg-warning/15 text-warning-foreground": props.look === "warning",
      },
    ]}
  >
    <Icon name={props.name} class="size-4" />
  </span>
);
