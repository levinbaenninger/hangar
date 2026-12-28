import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

/** Every page starts with one sentence that says how things are. */
export const PageShell = (props: {
  readonly title: string;
  readonly about?: string;
  readonly children: JSX.Element;
}) => (
  <div class="grid grid-cols-[minmax(0,1fr)] content-start gap-8 text-sm">
    <header class="grid gap-1.5">
      <h1 class="max-w-[28ch] text-2xl leading-tight font-medium text-balance wrap-anywhere">
        {props.title}
      </h1>
      <Show when={props.about}>
        {(about) => (
          <p class="text-muted-foreground max-w-[65ch] text-base">{about()}</p>
        )}
      </Show>
    </header>
    {props.children}
  </div>
);

export const Part = (props: {
  readonly title: string;
  readonly about?: string | undefined;
  readonly children: JSX.Element;
}) => (
  <section
    class="grid grid-cols-[minmax(0,1fr)] gap-2"
    aria-label={props.title}
  >
    <div class="grid gap-0.5">
      <h2 class="text-base font-medium">{props.title}</h2>
      <Show when={props.about}>
        {(about) => (
          <p class="text-muted-foreground max-w-[65ch] text-sm">{about()}</p>
        )}
      </Show>
    </div>
    {props.children}
  </section>
);
