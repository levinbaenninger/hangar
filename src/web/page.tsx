import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "./components/ui/empty.tsx";

/** A titled part of a page. */
export const Part = (props: {
  readonly title: string;
  readonly count?: number | undefined;
  readonly help?: JSX.Element;
  readonly children: JSX.Element;
}) => (
  <section
    class="grid grid-cols-[minmax(0,1fr)] gap-1.5"
    aria-label={props.title}
  >
    <div class="flex min-h-7 items-center gap-1.5">
      <h2 class="font-medium">{props.title}</h2>
      <Show when={props.count}>
        {(count) => (
          <span class="text-muted-foreground tabular-nums">{count()}</span>
        )}
      </Show>
      {props.help}
    </div>
    {props.children}
  </section>
);

export const NotFoundPage = () => (
  <Empty>
    <EmptyHeader>
      <EmptyTitle>No such page</EmptyTitle>
      <EmptyDescription>
        <a href="/">Go to Today</a>
      </EmptyDescription>
    </EmptyHeader>
  </Empty>
);
