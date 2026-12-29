import { createSignal } from "solid-js";

import { IconButton } from "./icon-button.tsx";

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
export const TerminalCommand = (props: { readonly text: string }) => (
  <div class="bg-muted flex items-center gap-2 rounded-lg py-1 pr-1 pl-3">
    <code class="min-w-0 flex-1 py-0.5 text-[0.8125rem] wrap-anywhere">
      {props.text}
    </code>
    <CopyButton text={props.text} />
  </div>
);
