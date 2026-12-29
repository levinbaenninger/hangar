import { For, Show, createSignal } from "solid-js";

import { itemId } from "../../shared/domain.ts";
import type { Group } from "../../shared/groups.ts";
import { ActionRow } from "../components/action-row.tsx";
import { EntryIcon } from "../components/entry-icon.tsx";
import { IconButton } from "../components/icon-button.tsx";
import { pageRows } from "../components/rows.tsx";
import { Button } from "../components/ui/button.tsx";
import { usePanel } from "../state/address.ts";
import { keepHint, canKeep } from "../state/choices.ts";
import type { Choice } from "../state/choices.ts";
import { useDecide } from "../state/decide.ts";
import { removePlan } from "../tasks/plans.ts";
import { useStart } from "../tasks/start.ts";

/** What was installed together, and the choice to keep or ignore it. */
export const GroupRow = (props: { readonly group: Group }) => {
  const decide = useDecide();
  const panel = usePanel();
  const start = useStart();
  const [expanded, setExpanded] = createSignal(false);
  const expandedText = () => (expanded() ? "true" : "false");
  const first = () => props.group.items.at(0);
  const isSingle = () => props.group.items.length === 1;
  /** Decides, and moves on to the next row, since this one disappears. */
  const choose = (choice: Choice) => {
    const rows = pageRows();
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
      const rows = pageRows();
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
              const item = first();
              if (item && isSingle()) {
                panel.show(itemId(item));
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
            title={keepHint(props.group.items)}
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
