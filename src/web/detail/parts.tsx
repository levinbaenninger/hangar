import { For, Show } from "solid-js";

import { TerminalCommand } from "../components/terminal-command.tsx";
import type { Fact } from "./facts.ts";

/** What there is to know, one line for each. */
export const Facts = (props: { readonly facts: readonly Fact[] }) => (
  <dl class="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-4 gap-y-2.5">
    <For each={props.facts} keyed={(fact) => fact.label}>
      {(fact) => (
        <>
          <dt class="text-muted-foreground">{fact().label}</dt>
          <dd class="wrap-anywhere">
            <Show when={fact().link} fallback={fact().text}>
              {(link) => (
                <a
                  class="underline-offset-4 hover:underline"
                  href={link()}
                  target="_blank"
                  rel="noreferrer"
                >
                  {fact().text} <span aria-hidden="true">↗</span>
                </a>
              )}
            </Show>
          </dd>
        </>
      )}
    </For>
  </dl>
);

/** A command with its purpose above it, set apart from the facts. */
export const CommandPart = (props: {
  readonly title: string;
  readonly command: string;
  readonly note?: string | undefined;
}) => (
  <section class="grid gap-2">
    <h3 class="text-muted-foreground">{props.title}</h3>
    <TerminalCommand text={props.command} />
    <Show when={props.note}>
      {(note) => <p class="text-muted-foreground">{note()}</p>}
    </Show>
  </section>
);

export const Rule = () => <hr class="border-border" />;
