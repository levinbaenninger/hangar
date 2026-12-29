import { useAtomValue } from "@effect/atom-solid";
import { For, Show, createMemo, createSignal } from "solid-js";

import { daysUntil, itemId, kindTitles } from "../../shared/domain.ts";
import type { Group } from "../../shared/groups.ts";
import { ActionRow, RowIcon } from "../components/action-row.tsx";
import { EntryIcon } from "../components/entry-icon.tsx";
import { Help } from "../components/help.tsx";
import { IconButton } from "../components/icon-button.tsx";
import { PageLayout } from "../components/page-layout.tsx";
import { Rows } from "../components/rows.tsx";
import { Section } from "../components/section.tsx";
import { Button, buttonVariants } from "../components/ui/button.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "../components/ui/empty.tsx";
import { Kbd } from "../components/ui/kbd.tsx";
import { useFilter, usePanel } from "../state/address.ts";
import { canKeep } from "../state/choices.ts";
import type { Choice } from "../state/choices.ts";
import { connectionAtom } from "../state/connection.ts";
import { useDecide } from "../state/decide.ts";
import { networkAtom } from "../state/network.ts";
import { groupsAtom, missingAtom, overviewAtom } from "../state/overview.ts";
import { pagePaths } from "../state/pages.ts";
import type { Page } from "../state/pages.ts";
import { latest } from "../state/results.ts";
import { installPlan, removePlan } from "../tasks/plans.ts";
import { useStart } from "../tasks/start.ts";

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
    const { machines = [], error = null } = latest(network()) ?? {};
    const { sections = [] } = latest(overview()) ?? {};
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

const ConcernRow = (props: { readonly concern: Concern }) => {
  const missing = useAtomValue(() => missingAtom);
  const start = useStart();
  return (
    <li>
      <ActionRow
        about={props.concern.about}
        hint={props.concern.about}
        title={props.concern.title}
        icon={<RowIcon name={props.concern.page} look="warning" />}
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
      </ActionRow>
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
      <ActionRow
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
      </ActionRow>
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

const needsYou = "Needs you";
const toDecide = "To decide";

export const TodayPage = () => {
  const allConcerns = useConcerns();
  const allGroups = useAtomValue(() => groupsAtom);
  const filter = useFilter();
  const concerns = createMemo(() =>
    allConcerns().filter(({ about = "", title }) =>
      filter.isShown(needsYou, title, about)
    )
  );
  const groups = createMemo(() =>
    allGroups().filter(({ about, items, title }) =>
      filter.isShown(toDecide, title, about, ...items.map(({ name }) => name))
    )
  );
  return (
    <PageLayout
      title="Today"
      chips={[
        { count: allConcerns().length, id: needsYou, label: needsYou },
        { count: allGroups().length, id: toDecide, label: toDecide },
      ]}
      isEmpty={concerns().length + groups().length === 0}
      empty={
        <Empty>
          <EmptyHeader>
            <EmptyTitle>All good</EmptyTitle>
            <EmptyDescription>Nothing to fix or decide.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      }
    >
      <Show when={concerns().length > 0}>
        <Section title={needsYou} count={concerns().length}>
          <Rows>
            <For each={concerns()} keyed={(concern) => concern.id}>
              {(concern) => <ConcernRow concern={concern()} />}
            </For>
          </Rows>
        </Section>
      </Show>
      <Show when={groups().length > 0}>
        <Section title={toDecide} count={groups().length} help={<DecideHelp />}>
          <Rows>
            <For each={groups()} keyed={(group) => group.id}>
              {(group) => <GroupRow group={group()} />}
            </For>
          </Rows>
        </Section>
      </Show>
    </PageLayout>
  );
};
