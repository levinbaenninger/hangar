import { For, Show, onSettled } from "solid-js";

import { useFilter } from "../state/address.ts";
import { Icon } from "./icons.tsx";
import { ToggleButton } from "./toggle-button.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "./ui/input-group.tsx";
import { Kbd } from "./ui/kbd.tsx";

/** Narrows a page down to one kind of thing. */
export interface Chip {
  readonly id: string;
  readonly label: string;
  readonly count: number;
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  target.matches("input, textarea, select, [contenteditable]");

/** A field that filters a page as you type, and chips to show one kind only. */
export const FilterBar = (props: { readonly chips: readonly Chip[] }) => {
  const filter = useFilter();
  let input: HTMLInputElement | undefined;
  const focus = (event: KeyboardEvent) => {
    const isPlain = !(event.metaKey || event.ctrlKey || event.altKey);
    if (event.key === "/" && isPlain && !isTyping(event.target)) {
      event.preventDefault();
      input?.focus();
    }
  };
  onSettled(() => {
    addEventListener("keydown", focus);
    return () => {
      removeEventListener("keydown", focus);
    };
  });
  const all = (): Chip => ({
    count: props.chips.reduce((sum, { count }) => sum + count, 0),
    id: "",
    label: "All",
  });
  const shown = () => [
    all(),
    ...props.chips.filter(({ count, id }) => count > 0 || id === filter.only()),
  ];
  /** With a single kind of thing, every choice would show the same. */
  const isUseful = () => shown().length > 2 || filter.only() !== "";
  return (
    <div class="grid gap-2">
      <InputGroup>
        <InputGroupAddon>
          <Icon name="search" class="size-4" />
        </InputGroupAddon>
        <InputGroupInput
          ref={(element: HTMLInputElement) => {
            input = element;
          }}
          aria-label="Filter"
          placeholder="Filter"
          value={filter.text()}
          onValueChange={filter.setText}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key === "Escape") {
              filter.setText("");
            }
          }}
        />
        <InputGroupAddon align="inline-end">
          <Kbd>/</Kbd>
        </InputGroupAddon>
      </InputGroup>
      <Show when={isUseful()}>
        <fieldset class="-mx-1 flex flex-wrap gap-0.5">
          <legend class="sr-only">Show only</legend>
          <For each={shown()} keyed={({ id }) => id}>
            {(chip) => (
              <ToggleButton
                isOn={filter.only() === chip().id}
                onClick={() => {
                  filter.setOnly(filter.only() === chip().id ? "" : chip().id);
                }}
              >
                {chip().label}
                <span class="text-muted-foreground font-normal tabular-nums">
                  {chip().count}
                </span>
              </ToggleButton>
            )}
          </For>
        </fieldset>
      </Show>
    </div>
  );
};
