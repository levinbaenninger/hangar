import type { JSX } from "@solidjs/web";
import { createSignal } from "solid-js";

import { Button } from "./components/ui/button.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "./components/ui/tooltip.tsx";
import { Icon } from "./icons.tsx";

/** A button that is only a picture, and says its name when asked. */
export const IconButton = (props: {
  readonly icon: Parameters<typeof Icon>[0]["name"];
  readonly label: string;
  readonly disabled?: boolean;
  readonly iconClass?: string;
  readonly keys?: JSX.Element;
  readonly onClick: () => void;
}) => (
  <Tooltip>
    <TooltipTrigger
      render={(part) => (
        <Button
          {...part}
          variant="ghost"
          size="icon-sm"
          class="text-muted-foreground"
          focusableWhenDisabled
          disabled={props.disabled ?? false}
          aria-label={props.label}
        />
      )}
      onClick={() => {
        props.onClick();
      }}
    >
      <Icon name={props.icon} class={props.iconClass} />
    </TooltipTrigger>
    <TooltipContent>
      {props.label} {props.keys}
    </TooltipContent>
  </Tooltip>
);

/** Explains a word where it stands, instead of a paragraph above it. */
export const Help = (props: { readonly children: JSX.Element }) => (
  <Tooltip>
    <TooltipTrigger
      render={(part) => (
        <Button
          {...part}
          variant="ghost"
          size="icon-xs"
          class="text-muted-foreground"
          aria-label="What is this?"
        />
      )}
    >
      <Icon name="help" />
    </TooltipTrigger>
    <TooltipContent class="max-w-72">
      <div class="grid gap-1.5">{props.children}</div>
    </TooltipContent>
  </Tooltip>
);

export const CopyButton = (props: {
  readonly text: string;
  readonly label?: string;
}) => {
  const [copied, setCopied] = createSignal(false);
  const copy = async () => {
    await navigator.clipboard.writeText(props.text);
    setCopied(true);
    setTimeout(() => {
      setCopied(false);
    }, 1500);
  };
  return (
    <IconButton
      icon={copied() ? "check" : "copy"}
      label={copied() ? "Copied" : (props.label ?? `Copy ${props.text}`)}
      onClick={() => {
        void copy();
      }}
    />
  );
};

/** A command to run in a terminal. */
export const Command = (props: { readonly text: string }) => (
  <div class="bg-muted flex items-center gap-2 rounded-lg py-1 pr-1 pl-3">
    <code class="min-w-0 flex-1 py-0.5 text-[0.8125rem] wrap-anywhere">
      {props.text}
    </code>
    <CopyButton text={props.text} />
  </div>
);
