import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { useFilter } from "../state/address.ts";
import { FilterBar } from "./filter-bar.tsx";
import type { Chip } from "./filter-bar.tsx";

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
