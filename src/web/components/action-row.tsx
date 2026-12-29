import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import type { IconName } from "./icons.tsx";
import { Icon } from "./icons.tsx";
import { Item, ItemActions, ItemContent } from "./ui/item.tsx";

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
  readonly name: IconName;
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
