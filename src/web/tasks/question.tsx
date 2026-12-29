import { Show } from "solid-js";

import { Button } from "../components/ui/button.tsx";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog.tsx";
import type { Plan } from "./plans.ts";

/** Asks before a task that is hard to take back. */
export const Question = (props: {
  readonly plan: Plan;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}) => (
  <>
    <DialogHeader>
      <DialogTitle>{props.plan.ask?.title}</DialogTitle>
      <DialogDescription>{props.plan.ask?.text}</DialogDescription>
    </DialogHeader>
    <Show when={props.plan.names.length > 0}>
      <p class="text-muted-foreground max-h-40 overflow-y-auto">
        {props.plan.names.join(", ")}
      </p>
    </Show>
    <DialogFooter>
      <Button
        variant="outline"
        onClick={() => {
          props.onCancel();
        }}
      >
        Cancel
      </Button>
      <Button
        variant={props.plan.task._tag === "Remove" ? "destructive" : "default"}
        onClick={() => {
          props.onConfirm();
        }}
      >
        {props.plan.ask?.action}
      </Button>
    </DialogFooter>
  </>
);
