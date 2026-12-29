import { useAtom, useAtomValue } from "@effect/atom-solid";
import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Atom } from "effect/reactivity";
import { For, Show, createMemo, createSignal, onSettled } from "solid-js";

import { singular } from "../../shared/groups.ts";
import { isDark, setTheme, theme } from "../app/theme.ts";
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
import { entryName, pageOf } from "../state/entries.ts";
import type { Entry } from "../state/entries.ts";
import { useSharing, networkAtom } from "../state/network.ts";
import { entriesAtom, missingAtom } from "../state/overview.ts";
import { pagePaths, pageTitles, pages } from "../state/pages.ts";
import { useRefresh } from "../state/refresh.ts";
import { latest } from "../state/results.ts";
import { installPlan } from "../tasks/plans.ts";
import { useStart } from "../tasks/start.ts";

export const paletteOpenAtom = Atom.make(false).pipe(Atom.keepAlive);

interface Action {
  readonly id: string;
  readonly icon: Parameters<typeof Icon>[0]["name"];
  readonly title: string;
  readonly note?: string;
  /** Other words people may type for it. */
  readonly words?: string;
  readonly run: () => void;
}

const noteOf = (entry: Entry) =>
  entry.type === "item" ? singular[entry.item.kind] : pageTitles[pageOf(entry)];

/** Names that start with the text come first, then other matches. */
const search = (actions: readonly Action[], text: string) => {
  const query = text.trim().toLowerCase();
  const rank = ({ title, words = "" }: Action) => {
    const name = title.toLowerCase();
    if (name.startsWith(query)) {
      return 0;
    }
    if (name.includes(query)) {
      return 1;
    }
    return words.toLowerCase().includes(query) ? 2 : 3;
  };
  return actions
    .filter((action) => rank(action) < 3)
    .toSorted((a, b) => rank(a) - rank(b));
};

const useActions = () => {
  const missing = useAtomValue(() => missingAtom);
  const network = useAtomValue(() => networkAtom);
  const start = useStart();
  const refresh = useRefresh();
  const sharing = useSharing();
  return createMemo((): readonly Action[] => {
    const { name = "", ports = [], shares = [] } = latest(network()) ?? {};
    const shared = new Set(
      shares.filter((share) => share.machine === name).map(({ port }) => port)
    );
    return [
      ...(missing().length === 0
        ? []
        : [
            {
              icon: "tool",
              id: "install",
              run: () => {
                start(installPlan);
              },
              title: "Install what's missing",
            } satisfies Action,
          ]),
      {
        icon: "refresh",
        id: "refresh",
        run: refresh.refresh,
        title: "Check again",
        words: "refresh reload",
      },
      {
        icon: isDark() ? "sun" : "moon",
        id: "theme",
        run: () => {
          setTheme(isDark() ? "light" : "dark");
        },
        title: isDark() ? "Light theme" : "Dark theme",
        words: "theme mode appearance",
      },
      ...(theme() === "system"
        ? []
        : [
            {
              icon: "machines",
              id: "theme-system",
              run: () => {
                setTheme("system");
              },
              title: "Theme of the system",
              words: "theme mode appearance automatic",
            } satisfies Action,
          ]),
      ...ports
        .filter(
          ({ isApp, port, url }) => !isApp && url === null && !shared.has(port)
        )
        .map(({ port, program }): Action => ({
          icon: "machines",
          id: `share ${port}`,
          note: program,
          run: () => {
            sharing.share(port);
          },
          title: `Share port ${port}`,
        })),
      ...shares
        .filter(({ machine, onList }) => onList && machine === name)
        .map(({ port, program }): Action => ({
          icon: "machines",
          id: `stop ${port}`,
          note: program,
          run: () => {
            sharing.stop(port);
          },
          title: `Stop sharing port ${port}`,
        })),
    ];
  });
};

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
          entries().map((entry): Action => ({
            icon: pageOf(entry),
            id: entry.id,
            note: noteOf(entry),
            run: () => {
              panel.visit(entry);
            },
            title: entryName(entry),
            words:
              entry.type === "item"
                ? `${entry.item.name} ${entry.item.about}`
                : "",
          })),
          query()
        ).slice(0, mostResults)
  );

  const onKey = (event: KeyboardEvent) => {
    if (event.key === "k" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      setOpen((isOpen) => !isOpen);
    } else if (event.key === "Escape" && open()) {
      // The input would only clear its text, and need a second press to close.
      event.stopPropagation();
      setOpen(false);
      setQuery("");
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
          setOpen(false);
          setQuery("");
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
