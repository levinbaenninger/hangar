import { useAtomValue } from "@effect/atom-solid";
import type { JSX } from "@solidjs/web";
import { Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { For, Show, createMemo, createSignal } from "solid-js";

import { daysUntil, itemId, kindTitles } from "../shared/domain.ts";
import type { Group } from "../shared/groups.ts";
import { Button, buttonVariants } from "./components/ui/button.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "./components/ui/empty.tsx";
import { Item, ItemActions, ItemContent } from "./components/ui/item.tsx";
import { Kbd } from "./components/ui/kbd.tsx";
import { canKeep, useDecide } from "./decide.ts";
import type { Choice } from "./decide.ts";
import { EntryIcon } from "./entry-icon.tsx";
import { Icon } from "./icons.tsx";
import { Part } from "./page.tsx";
import { usePanel } from "./panel.ts";
import { installPlan, removePlan, useStart } from "./plans.ts";
import {
  connectionAtom,
  groupsAtom,
  missingAtom,
  networkAtom,
  overviewAtom,
  pagePaths,
} from "./state.ts";
import type { Page } from "./state.ts";
import { Help, IconButton } from "./tips.tsx";

/** Something that breaks, or soon will, unless the user does something. */
interface Concern {
  readonly id: string;
  readonly page: Page;
  readonly title: string;
  readonly about?: string;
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
  const connection = useAtomValue(() => connectionAtom);
  return createMemo((): readonly Concern[] => {
    const now = Date.now();
    const problems = connection()?.problems ?? [];
    const { machines = [], error = null } =
      Option.getOrUndefined(AsyncResult.value(network())) ?? {};
    const { sections = [] } =
      Option.getOrUndefined(AsyncResult.value(overview())) ?? {};
    return [
      ...problems.map((problem): Concern => ({
        about: problem,
        id: problem,
        page: "files",
        title: "Files are not synced",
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
              title: `${missing().length} missing on this machine`,
            } satisfies Concern,
          ]),
      ...(error === null
        ? []
        : [
            {
              id: "tailscale",
              page: "machines",
              title: error,
            } satisfies Concern,
          ]),
      ...machines
        .filter(({ keyExpiry }) => daysUntil(keyExpiry, now) <= 30)
        .map(({ isSelf, keyExpiry, name }): Concern => ({
          action: "machines",
          id: `key ${name}`,
          page: "machines",
          title: `${isSelf ? "This machine" : name} leaves Tailscale on ${date.format(keyExpiry ?? now)}`,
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
  readonly about?: string | undefined;
  readonly children?: JSX.Element;
}) => (
  <Item
    size="xs"
    class="hover:bg-muted/50 focus-within:bg-muted/50 gap-3 px-2.5 py-1.5 sm:flex-nowrap"
  >
    {props.icon}
    <ItemContent class="min-w-0 max-sm:basis-32 sm:flex-row sm:items-baseline sm:gap-2.5!">
      <span class="shrink-0 font-medium">{props.title}</span>
      <Show when={props.about}>
        {(about) => (
          <span class="text-muted-foreground truncate" title={about()}>
            {about()}
          </span>
        )}
      </Show>
    </ItemContent>
    <ItemActions class="shrink-0 gap-1">{props.children}</ItemActions>
  </Item>
);

const ConcernRow = (props: { readonly concern: Concern }) => {
  const missing = useAtomValue(() => missingAtom);
  const start = useStart();
  return (
    <li>
      <Row
        about={props.concern.about}
        title={props.concern.title}
        icon={
          <span class="bg-warning/15 text-warning-foreground grid size-8 shrink-0 place-items-center rounded-lg">
            <Icon name={props.concern.page} class="size-4" />
          </span>
        }
      >
        <Show when={props.concern.action === "install"}>
          <Button
            size="sm"
            variant="ghost"
            class="text-muted-foreground"
            onClick={() => {
              start(removePlan(missing()));
            }}
          >
            Take off the list
          </Button>
          <Button
            size="sm"
            onClick={() => {
              start(installPlan);
            }}
          >
            Install
          </Button>
        </Show>
        <Show when={props.concern.action === "machines"}>
          <a
            href={pagePaths.machines}
            class={buttonVariants({ size: "sm", variant: "outline" })}
          >
            Renew
          </a>
        </Show>
      </Row>
    </li>
  );
};

/** What Keep does when it can't keep all of them. */
const keepHint = (group: Group) => {
  const kept = group.items.filter(canKeep).length;
  const others = group.items.length - kept;
  return others === 0
    ? undefined
    : `Keeps ${kept}, ignores the ${others} that come with an app`;
};

const GroupRow = (props: { readonly group: Group }) => {
  const decide = useDecide();
  const panel = usePanel();
  const start = useStart();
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
                panel.show(itemId(first() ?? { kind: "app", name: "" }));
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
            size="sm"
            variant="outline"
            title={keepHint(props.group)}
            onClick={() => {
              choose("keep");
            }}
            aria-label={`Keep ${props.group.title}`}
          >
            Keep
          </Button>
        </Show>
        <Button
          size="sm"
          variant="ghost"
          class="text-muted-foreground"
          onClick={() => {
            choose("ignore");
          }}
          aria-label={`Ignore ${props.group.title}`}
        >
          Ignore
        </Button>
        <Show when={props.group.items.every((item) => item.remove !== null)}>
          <IconButton
            icon="trash"
            label={`Uninstall ${props.group.title}`}
            onClick={() => {
              start(removePlan(props.group.items));
            }}
          />
        </Show>
      </Row>
      <Show when={expanded()}>
        <ul class="mb-2 ml-13.5 grid gap-1">
          <For each={props.group.items}>
            {(item) => (
              <li>
                <button
                  type="button"
                  class="text-muted-foreground hover:text-foreground text-left text-sm underline-offset-4 hover:underline"
                  onClick={() => {
                    panel.show(itemId(item));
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

const DecideHelp = () => (
  <Help>
    <p>
      <Kbd>K</Kbd> Keep: installed on a new machine too
    </p>
    <p>
      <Kbd>I</Kbd> Ignore: stays here, never asked again
    </p>
  </Help>
);

export const TodayPage = () => {
  const concerns = useConcerns();
  const groups = useAtomValue(() => groupsAtom);
  return (
    <div class="grid grid-cols-[minmax(0,1fr)] gap-8">
      <h1 class="sr-only">Today</h1>
      <Show when={concerns().length > 0}>
        <Part title="Needs you">
          <ul class="-mx-2.5 grid grid-cols-[minmax(0,1fr)]">
            <For each={concerns()} keyed={(concern) => concern.id}>
              {(concern) => <ConcernRow concern={concern()} />}
            </For>
          </ul>
        </Part>
      </Show>
      <Show when={groups().length > 0}>
        <Part title="To decide" count={groups().length} help={<DecideHelp />}>
          <ul class="-mx-2.5 grid grid-cols-[minmax(0,1fr)]">
            <For each={groups()} keyed={(group) => group.id}>
              {(group) => <GroupRow group={group()} />}
            </For>
          </ul>
        </Part>
      </Show>
      <Show when={concerns().length + groups().length === 0}>
        <Empty>
          <EmptyHeader>
            <EmptyTitle>All good</EmptyTitle>
            <EmptyDescription>Nothing to fix or decide.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </Show>
    </div>
  );
};
