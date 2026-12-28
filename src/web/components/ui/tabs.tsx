import { type ComponentProps } from "@solidjs/web";
import * as TabsPrimitive from "@ui-sdk/solid/tabs";
import { cva, type VariantProps } from "class-variance-authority";
import { omit } from "solid-js";

import { cn } from "~/lib/utils";
type TabsProps = Omit<ComponentProps<typeof TabsPrimitive.Tabs>, "class"> & {
  class?: string;
};
const Tabs = (props: TabsProps) => {
  const others = omit(props, "class", "orientation");
  return (
    <TabsPrimitive.Tabs
      data-orientation={props.orientation ?? "horizontal"}
      orientation={props.orientation ?? "horizontal"}
      class={cn(
        "group/tabs flex gap-2 data-[orientation=horizontal]:flex-col",
        props.class
      )}
      {...others}
    />
  );
};
const tabsListVariants = cva(
  "group/tabs-list text-muted-foreground inline-flex w-fit items-center justify-center rounded-lg p-[3px] group-data-horizontal/tabs:h-8 group-data-[orientation=vertical]/tabs:h-fit group-data-[orientation=vertical]/tabs:flex-col data-[variant=line]:rounded-none",
  {
    variants: {
      variant: {
        default: "bg-muted",
        line: "gap-1 bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);
type TabsListProps = (Omit<
  ComponentProps<typeof TabsPrimitive.TabsList>,
  "class"
> & {
  class?: string;
}) &
  VariantProps<typeof tabsListVariants>;
const TabsList = (props: TabsListProps) => {
  const others = omit(props, "variant", "class");
  const variant = () => props.variant ?? "default";
  return (
    <TabsPrimitive.TabsList
      class={cn(tabsListVariants({ variant: variant() }), props.class)}

      data-variant={variant()}
      {...others}
    />
  );
};
type TabTriggerProps = Omit<
  ComponentProps<typeof TabsPrimitive.TabsTab>,
  "class"
> & {
  class?: string;
};
const TabsTrigger = (props: TabTriggerProps) => (
  <TabsPrimitive.TabsTab
    {...props}
    class={cn(
      "text-foreground/60 hover:text-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:outline-ring dark:text-muted-foreground dark:hover:text-foreground relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap transition-all group-data-[orientation=vertical]/tabs:w-full group-data-[orientation=vertical]/tabs:justify-start focus-visible:ring-[3px] focus-visible:outline-1 disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 group-data-[variant=default]/tabs-list:data-[selected]:shadow-sm group-data-[variant=line]/tabs-list:data-[selected]:shadow-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
      "group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-[selected]:bg-transparent dark:group-data-[variant=line]/tabs-list:data-[selected]:border-transparent dark:group-data-[variant=line]/tabs-list:data-[selected]:bg-transparent",
      "data-[selected]:bg-background data-[selected]:text-foreground dark:data-[selected]:border-input dark:data-[selected]:bg-input/30 dark:data-[selected]:text-foreground",
      "after:bg-foreground after:absolute after:opacity-0 after:transition-opacity group-data-[orientation=horizontal]/tabs:after:inset-x-0 group-data-[orientation=horizontal]/tabs:after:-bottom-1.25 group-data-[orientation=horizontal]/tabs:after:h-0.5 group-data-[orientation=vertical]/tabs:after:inset-y-0 group-data-[orientation=vertical]/tabs:after:-right-1 group-data-[orientation=vertical]/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-[selected]:after:opacity-100",
      props.class
    )}
  />
);
type TabsContentProps = Omit<
  ComponentProps<typeof TabsPrimitive.TabsPanel>,
  "class"
> & {
  class?: string;
};
const TabsContent = (props: TabsContentProps) => (
  <TabsPrimitive.TabsPanel
    {...props}
    class={cn("flex-1 text-sm outline-none", props.class)}
  />
);
export { Tabs, TabsContent, TabsList, tabsListVariants, TabsTrigger };
