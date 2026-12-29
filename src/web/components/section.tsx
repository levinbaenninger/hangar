import type { JSX } from "@solidjs/web";
import { Show, createSignal } from "solid-js";

import { useFilter } from "../state/address.ts";
import { Icon } from "./icons.tsx";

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
