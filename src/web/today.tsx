import { useAtomSet, useAtomValue } from "@effect/atom-solid";
import type { JSX } from "@solidjs/web";
import { Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { For, Show, createMemo, createSignal } from "solid-js";

import { daysUntil, kindTitles } from "../shared/domain.ts";
import type { Group } from "../shared/groups.ts";
import { Button } from "./components/ui/button.tsx";
import { Item, ItemActions, ItemContent } from "./components/ui/item.tsx";
import { canKeep, useDecide } from "./decide.ts";
import type { Choice } from "./decide.ts";
import { EntryIcon } from "./entry-icon.tsx";
import { PageIcon } from "./icons.tsx";
import { PageShell, Part } from "./page.tsx";
import {
  groupsAtom,
  installAtom,
  itemId,
  missingAtom,
  networkAtom,
  openIdAtom,
  overviewAtom,
  pageAtom,
  syncAtom,
} from "./state.ts";
import type { Page } from "./state.ts";

/** Something that breaks, or soon will, unless the user does something. */
interface Concern {
  readonly id: string;
  readonly page: Page;
  readonly title: string;
  readonly about: string;
  readonly action?: "install" | "machines";
}

const date = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
});

const useConcerns = () => {
  const missing = useAtomValue(() => missingAtom);
  const network = useAtomValue(() => networkAtom);
  const overview = useAtomValue(() => overviewAtom);
  const sync = useAtomValue(() => syncAtom);
  return createMemo((): readonly Concern[] => {
    const now = Date.now();
    const problems = Option.getOrElse(AsyncResult.value(sync()), () => []);
    const { machines = [], error = null } =
      Option.getOrUndefined(AsyncResult.value(network())) ?? {};
    const { sections = [] } =
      Option.getOrUndefined(AsyncResult.value(overview())) ?? {};
    return [
      ...problems.map((problem): Concern => ({
        about: `Files: ${problem}`,
        id: problem,
        page: "files",
        title: "Your files need attention",
      })),
      ...(missing().length === 0
        ? []
        : [
            {
              about: missing()
                .map((item) => item.title)
                .join(", "),
              action: "install",
              id: "missing",
              page: "tool",
              title:
                missing().length === 1
                  ? "One item on your list is missing here"
                  : `${missing().length} items on your list are missing here`,
            } satisfies Concern,
          ]),
      ...(error === null
        ? []
        : [
            {
              about: "Your other machines can't reach this one.",
              id: "tailscale",
              page: "machines",
              title: error,
            } satisfies Concern,
          ]),
      ...machines
        .filter(({ keyExpiry }) => daysUntil(keyExpiry, now) <= 30)
        .map(({ isSelf, keyExpiry, name }): Concern => ({
          about: "Its key expires then. Sign in again before that.",
          action: "machines",
          id: `key ${name}`,
          page: "machines",
          title: `${isSelf ? "This machine" : name} drops off Tailscale on ${date.format(keyExpiry ?? now)}`,
        })),
      ...sections.flatMap(({ error: failure, kind }): readonly Concern[] =>
        failure === null
          ? []
          : [
              {
                about: failure,
                id: `section ${kind}`,
                page: kind,
                title: `Could not check: ${kindTitles[kind]}`,
              },
            ]
      ),
    ];
  });
};

const Row = (props: {
  readonly icon: JSX.Element;
  readonly title: JSX.Element;
  readonly about: string;
  readonly children?: JSX.Element;
}) => (
  <Item size="xs" class="flex-nowrap gap-3 px-0 max-sm:flex-wrap">
    {props.icon}
    <ItemContent class="min-w-0 gap-0.5">
      <div class="font-medium wrap-anywhere">{props.title}</div>
      <p class="text-muted-foreground wrap-anywhere">{props.about}</p>
    </ItemContent>
    <ItemActions class="shrink-0 max-sm:basis-full max-sm:flex-wrap max-sm:pl-12">
      {props.children}
    </ItemActions>
  </Item>
);

const ConcernRow = (props: { readonly concern: Concern }) => {
  const go = useAtomSet(() => pageAtom);
  const install = useAtomSet(() => installAtom);
  return (
    <li>
      <Row
        about={props.concern.about}
        title={props.concern.title}
        icon={
          <span class="bg-warning/15 text-warning-foreground grid size-9 shrink-0 place-items-center rounded-lg">
            <PageIcon page={props.concern.page} class="size-4.5" />
          </span>
        }
      >
        <Show when={props.concern.action === "install"}>
          <Button
            onClick={() => {
              install();
            }}
          >
            Install
          </Button>
        </Show>
        <Show when={props.concern.action === "machines"}>
          <Button
            variant="outline"
            onClick={() => {
              go("machines");
            }}
          >
            Show how
          </Button>
        </Show>
      </Row>
    </li>
  );
};

const GroupRow = (props: { readonly group: Group }) => {
  const decide = useDecide();
  const open = useAtomSet(() => openIdAtom);
  const [expanded, setExpanded] = createSignal(false);
  const expandedText = () => (expanded() ? "true" : "false");
  const first = () => props.group.items.at(0);
  const isSingle = () => props.group.items.length === 1;
  /** Decides, and moves on to the next row, since this one disappears. */
  const choose = (choice: Choice) => {
    const rows = [...document.querySelectorAll<HTMLElement>("[data-row]")];
    const at = rows.findIndex((row) => row.dataset.row === props.group.id);
    (rows[at + 1] ?? rows[at - 1])?.focus();
    decide(props.group.title, props.group.items, choice);
  };
  /** K and I decide from the keyboard, arrows move between rows. */
  const onKeyDown = (event: KeyboardEvent & { currentTarget: HTMLElement }) => {
    const key = event.key.toLowerCase();
    if (event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    if (key === "arrowdown" || key === "arrowup") {
      const rows = [...document.querySelectorAll<HTMLElement>("[data-row]")];
      const step = key === "arrowdown" ? 1 : -1;
      event.preventDefault();
      rows[rows.indexOf(event.currentTarget) + step]?.focus();
    } else if (
      key === "i" ||
      (key === "k" && props.group.items.some(canKeep))
    ) {
      event.preventDefault();
      choose(key === "k" ? "keep" : "ignore");
    }
  };
  return (
    <li>
      <Row
        about={props.group.about}
        title={
          <button
            type="button"
            data-row={props.group.id}
            class="focus-visible:ring-ring/50 rounded-sm text-left underline-offset-4 outline-none hover:underline focus-visible:ring-[3px]"
            aria-expanded={isSingle() ? undefined : expandedText()}
            onKeyDown={onKeyDown}
            onClick={() => {
              if (isSingle()) {
                open(itemId(first() ?? { kind: "app", name: "" }));
              } else {
                setExpanded((isOpen) => !isOpen);
              }
            }}
          >
            {props.group.title}
          </button>
        }
        icon={
          <Show when={first()}>
            {(item) => <EntryIcon id={itemId(item())} page={item().kind} />}
          </Show>
        }
      >
        <Show when={props.group.items.some(canKeep)}>
          <Button
            onClick={() => {
              choose("keep");
            }}
            aria-label={`Keep ${props.group.title}`}
          >
            Keep
          </Button>
        </Show>
        <Button
          variant="outline"
          onClick={() => {
            choose("ignore");
          }}
          aria-label={`Ignore ${props.group.title}`}
        >
          Ignore
        </Button>
      </Row>
      <Show when={expanded()}>
        <ul class="mb-2 ml-12 grid gap-1">
          <For each={props.group.items}>
            {(item) => (
              <li>
                <button
                  type="button"
                  class="text-muted-foreground hover:text-foreground text-left text-sm underline-offset-4 hover:underline"
                  onClick={() => {
                    open(itemId(item));
                  }}
                >
                  {item.title}
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </li>
  );
};

const headline = (concerns: number, groups: number) => {
  if (concerns > 0) {
    const things =
      concerns === 1 ? "One thing needs" : `${concerns} things need`;
    return groups > 0
      ? `${things} you soon. The rest can wait.`
      : `${things} you soon.`;
  }
  return groups > 0
    ? "Nothing is broken. A few things to decide."
    : "All good. Nothing to decide.";
};

export const TodayPage = () => {
  const concerns = useConcerns();
  const groups = useAtomValue(() => groupsAtom);
  const waiting = () =>
    groups().reduce((sum, group) => sum + group.items.length, 0);
  return (
    <PageShell title={headline(concerns().length, groups().length)}>
      <Show when={concerns().length > 0}>
        <Part title="Do this first">
          <ul class="grid grid-cols-[minmax(0,1fr)]">
            <For each={concerns()} keyed={(concern) => concern.id}>
              {(concern) => <ConcernRow concern={concern()} />}
            </For>
          </ul>
        </Part>
      </Show>
      <Show when={groups().length > 0}>
        <Part
          title="Installed, but not on your list"
          about={`Keep what you want on a new machine, ignore the rest. ${waiting()} items in ${groups().length} decisions. On a selected name, K keeps, I ignores and the arrow keys move.`}
        >
          <ul class="grid grid-cols-[minmax(0,1fr)]">
            <For each={groups()} keyed={(group) => group.id}>
              {(group) => <GroupRow group={group()} />}
            </For>
          </ul>
        </Part>
      </Show>
    </PageShell>
  );
};
