// Inline SVG icons from Lucide (https://lucide.dev), ISC License, Copyright (c) Lucide Icons and Contributors.
import { type ComponentProps } from "@solidjs/web";
import * as DialogPrimitive from "@ui-sdk/solid/dialog";
import { omit, Show, type Component } from "solid-js";

import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
type DialogProps = ComponentProps<typeof DialogPrimitive.Dialog>;
const Dialog: Component<DialogProps> = (props) => (
  <DialogPrimitive.Dialog {...props} />
);
type DialogTriggerProps = Omit<
  ComponentProps<typeof DialogPrimitive.DialogTrigger>,
  "class"
> & {
  class?: string;
};
const DialogTrigger = (props: DialogTriggerProps) => (
  <DialogPrimitive.DialogTrigger {...props} />
);
type DialogCloseProps = Omit<
  ComponentProps<typeof DialogPrimitive.DialogClose>,
  "class"
> & {
  class?: string;
};
const DialogClose = (props: DialogCloseProps) => (
  <DialogPrimitive.DialogClose {...props} />
);
type DialogOverlayProps = Omit<
  ComponentProps<typeof DialogPrimitive.DialogBackdrop>,
  "class"
> & {
  class?: string;
};
const DialogOverlay = (props: DialogOverlayProps) => (
  <DialogPrimitive.DialogBackdrop
    {...props}
    class={cn(
      "data-ending-style:animate-out data-ending-style:fade-out-0 data-ending-style:fill-mode-forwards data-open:animate-in data-open:fade-in-0 fixed inset-0 isolate z-50 bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs",
      props.class
    )}
  />
);
type DialogContentProps = (Omit<
  ComponentProps<typeof DialogPrimitive.DialogContent>,
  "class"
> & {
  class?: string;
}) & {
  showCloseButton?: boolean;
};
const DialogContent = (props: DialogContentProps) => {
  const others = omit(props, "children", "showCloseButton");
  return (
    <>
      <DialogOverlay />
      <DialogPrimitive.DialogContent
        {...others}
        class={cn(
          "bg-popover text-popover-foreground ring-foreground/10 data-ending-style:animate-out data-ending-style:fade-out-0 data-ending-style:fill-mode-forwards data-ending-style:zoom-out-95 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl p-4 text-sm ring-1 duration-100 outline-none sm:max-w-sm",
          props.class
        )}
      >
        {props.children}
        <Show when={props.showCloseButton !== false}>
          <DialogPrimitive.DialogClose
            render={(partProps) => (
              <Button {...partProps} variant="ghost" size="icon-sm" />
            )}

            class="absolute top-2 right-2"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
            <span class="sr-only">Close</span>
          </DialogPrimitive.DialogClose>
        </Show>
      </DialogPrimitive.DialogContent>
    </>
  );
};
type DialogHeaderProps = ComponentProps<"div">;
const DialogHeader = (props: DialogHeaderProps) => (
  <div
    data-slot="dialog-header"
    {...props}
    class={cn("flex flex-col gap-2", props.class)}
  />
);
type DialogFooterProps = (Omit<ComponentProps<"div">, "class"> & {
  class?: string;
}) & {
  showCloseButton?: boolean;
};
const DialogFooter = (props: DialogFooterProps) => {
  const others = omit(props, "children", "showCloseButton");
  return (
    <div
      data-slot="dialog-footer"
      {...others}
      class={cn(
        "bg-muted/50 -mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t p-4 sm:flex-row sm:justify-end",
        props.class
      )}
    >
      {props.children}
      <Show when={props.showCloseButton}>
        <DialogPrimitive.DialogClose
          render={(partProps) => <Button {...partProps} variant="outline" />}
        >
          Close
        </DialogPrimitive.DialogClose>
      </Show>
    </div>
  );
};
type DialogTitleProps = Omit<
  ComponentProps<typeof DialogPrimitive.DialogTitle>,
  "class"
> & {
  class?: string;
};
const DialogTitle = (props: DialogTitleProps) => (
  <DialogPrimitive.DialogTitle
    {...props}
    class={cn("text-base leading-none font-medium", props.class)}
  />
);
type DialogDescriptionProps = Omit<
  ComponentProps<typeof DialogPrimitive.DialogDescription>,
  "class"
> & {
  class?: string;
};
const DialogDescription = (props: DialogDescriptionProps) => (
  <DialogPrimitive.DialogDescription
    {...props}
    class={cn(
      "text-muted-foreground *:[a]:hover:text-foreground text-sm *:[a]:underline *:[a]:underline-offset-3",
      props.class
    )}
  />
);
export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogTitle,
  DialogTrigger,
  type DialogCloseProps,
  type DialogContentProps,
  type DialogDescriptionProps,
  type DialogFooterProps,
  type DialogHeaderProps,
  type DialogOverlayProps,
  type DialogProps,
  type DialogTitleProps,
  type DialogTriggerProps,
};
