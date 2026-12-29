import type { JSX } from "@solidjs/web";

import { Button } from "./ui/button.tsx";

/** A choice that looks pressed while it holds. */
export const ToggleButton = (props: {
  readonly isOn: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly children: JSX.Element;
}) => (
  <Button
    size="sm"
    variant={props.isOn ? "secondary" : "ghost"}
    class={props.isOn ? "" : "text-muted-foreground"}
    aria-pressed={props.isOn ? "true" : "false"}
    disabled={props.disabled ?? false}
    onClick={() => {
      props.onClick();
    }}
  >
    {props.children}
  </Button>
);
