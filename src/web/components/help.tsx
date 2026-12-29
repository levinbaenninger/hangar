import type { JSX } from "@solidjs/web";

import { Icon } from "./icons.tsx";
import { Button } from "./ui/button.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip.tsx";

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
