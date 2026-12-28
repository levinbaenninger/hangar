import { type ComponentProps } from "@solidjs/web";

import { cn } from "~/lib/utils";

const Skeleton = (props: ComponentProps<"div">) => (
  <div
    data-slot="skeleton"
    {...props}
    class={cn("bg-muted animate-pulse rounded-md", props.class)}
  />
);

export { Skeleton };
