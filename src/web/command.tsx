import { createSignal } from "solid-js";

import { Button } from "./components/ui/button.tsx";

/** A command or address with a button that copies it. */
export const Copyable = (props: { readonly text: string }) => {
  const [copied, setCopied] = createSignal(false);
  const copy = async () => {
    await navigator.clipboard.writeText(props.text);
    setCopied(true);
    setTimeout(() => {
      setCopied(false);
    }, 1500);
  };
  return (
    <div class="bg-muted flex items-start gap-2 rounded-lg py-1.5 pr-1.5 pl-3">
      <code class="min-w-0 flex-1 py-0.5 text-[0.8125rem] wrap-anywhere">
        {props.text}
      </code>
      <Button
        size="xs"
        variant="ghost"
        onClick={() => {
          void copy();
        }}
        aria-label={`Copy: ${props.text}`}
      >
        {copied() ? "Copied" : "Copy"}
      </Button>
    </div>
  );
};
