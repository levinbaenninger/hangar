import { useAtom, useAtomValue } from "@effect/atom-solid";
import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Atom } from "effect/reactivity";
import { For, Show, createMemo, createSignal, onSettled } from "solid-js";

import { Icon } from "../components/icons.tsx";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
} from "../components/ui/command.tsx";
import { usePanel } from "../state/address.ts";
import { entriesAtom } from "../state/overview.ts";
import { pagePaths, pageTitles, pages } from "../state/pages.ts";
import { useActions } from "./actions.ts";
import { search, toAction } from "./search.ts";
import type { Action } from "./search.ts";

export const paletteOpenAtom = Atom.make(false).pipe(Atom.keepAlive);

const Group = (props: {
  readonly title: string;
  readonly actions: readonly Action[];
}): JSX.Element => (
  <Show when={props.actions.length > 0}>
    <CommandGroup>
      <CommandGroupLabel>{props.title}</CommandGroupLabel>
      <For each={props.actions} keyed={(action) => action.id}>
        {(action) => (
          <CommandItem value={action().id}>
            <Icon name={action().icon} class="text-muted-foreground" />
            <span class="truncate">{action().title}</span>
            <span class="text-muted-foreground ml-auto shrink-0 pl-4 text-xs">
              {action().note}
            </span>
          </CommandItem>
        )}
      </For>
    </CommandGroup>
  </Show>
);

const mostResults = 40;

/** Goes anywhere and does anything, from the keyboard. */
export const Palette = () => {
  const [open, setOpen] = useAtom(() => paletteOpenAtom);
  const panel = usePanel();
  const navigate = useNavigate();
  const entries = useAtomValue(() => entriesAtom);
  const pageActions = pages.map((page): Action => ({
    icon: page,
    id: `page ${page}`,
    run: () => {
      navigate(pagePaths[page]);
    },
    title: pageTitles[page],
  }));
  const [query, setQuery] = createSignal("");
  const actions = useActions();
  const foundActions = createMemo(() => search(actions(), query()));
  const foundPages = createMemo(() => search(pageActions, query()));
  const foundEntries = createMemo(() =>
    query().trim() === ""
      ? []
      : search(
          entries().map((entry) =>
            toAction(entry, () => {
              panel.visit(entry);
            })
          ),
          query()
        ).slice(0, mostResults)
  );

  const close = () => {
    setOpen(false);
    setQuery("");
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "k" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      setOpen((isOpen) => !isOpen);
    } else if (event.key === "Escape" && open()) {
      // The input would only clear its text, and need a second press to close.
      event.stopPropagation();
      close();
    }
  };
  onSettled(() => {
    addEventListener("keydown", onKey, { capture: true });
    return () => {
      removeEventListener("keydown", onKey, { capture: true });
    };
  });

  return (
    <CommandDialog
      open={open()}
      onOpenChange={(isOpen) => {
        setOpen(isOpen);
        setQuery("");
      }}
      title="Search and actions"
      description="Type to find anything, Enter to open it"
      class="sm:max-w-xl"
    >
      <Command
        filter={false}
        query={query()}
        onQueryChange={(text) => {
          setQuery(text);
        }}
        onAction={(id) => {
          const action = [
            ...foundActions(),
            ...foundPages(),
            ...foundEntries(),
          ].find((candidate) => candidate.id === id);
          close();
          action?.run();
        }}
      >
        <CommandInput
          aria-label="Search and actions"
          placeholder="Search or do something"
        />
        <CommandList class="max-h-[min(24rem,60dvh)]">
          <Group title="Actions" actions={foundActions()} />
          <Group title="Go to" actions={foundPages()} />
          <Group title="Results" actions={foundEntries()} />
        </CommandList>
        <CommandEmpty>Nothing found</CommandEmpty>
      </Command>
    </CommandDialog>
  );
};
