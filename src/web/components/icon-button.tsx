import type { JSX } from "@solidjs/web";

import type { IconName } from "./icons.tsx";
import { Icon } from "./icons.tsx";
import { Button } from "./ui/button.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip.tsx";

/** A button that is only a picture, and says its name when asked. */
export const IconButton = (props: {
  readonly icon: IconName;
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
