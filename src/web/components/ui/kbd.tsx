import { type ComponentProps } from "@solidjs/web";

import { cn } from "~/lib/utils";

type KbdProps = ComponentProps<"kbd">;

const Kbd = (props: KbdProps) => (
  <kbd
    data-slot="kbd"
    {...props}
    class={cn(
      "bg-muted text-muted-foreground in-data-[slot=tooltip-content]:bg-background/20 in-data-[slot=tooltip-content]:text-background in-data-[slot=tooltip-content]:dark:bg-background/10 pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm px-1 font-sans text-xs font-medium select-none [&_svg:not([class*='size-'])]:size-3",
      props.class
    )}
  />
);

type KbdGroupProps = ComponentProps<"span">;

const KbdGroup = (props: KbdGroupProps) => (
  <span
    data-slot="kbd-group"
    {...props}
    class={cn("inline-flex items-center gap-1", props.class)}
  />
);

export { Kbd, KbdGroup, type KbdGroupProps, type KbdProps };
