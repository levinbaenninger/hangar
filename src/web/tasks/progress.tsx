import { For, Show, createEffect } from "solid-js";

import { TerminalCommand } from "../components/terminal-command.tsx";
import { Button } from "../components/ui/button.tsx";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog.tsx";
import { Spinner } from "../components/ui/spinner.tsx";
import { needsPassword } from "./log.ts";
import type { LogLine, TaskLog } from "./log.ts";
import type { Plan } from "./plans.ts";

const lineClass: Record<LogLine["type"], string> = {
  command: "mt-3 font-medium text-foreground first:mt-0",
  failure: "text-destructive",
  output: "text-muted-foreground",
};

/** What a task does while it runs, and why it stopped when it failed. */
export const Progress = (props: {
  readonly plan: Plan;
  readonly log: TaskLog;
  readonly isRunning: boolean;
  readonly why: string;
  readonly onClose: () => void;
}) => {
  let output: HTMLPreElement | undefined;
  createEffect(
    // Their number stops growing when the log is full.
    () => props.log.lines,
    () => {
      output?.scrollTo({ top: output.scrollHeight });
    }
  );
  return (
    <>
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2">
          <Show when={props.isRunning} fallback={props.plan.failed}>
            <Spinner /> {props.plan.doing}
          </Show>
        </DialogTitle>
        <DialogDescription>
          <Show when={props.isRunning} fallback={props.why}>
            Keep this page open until it's done.
          </Show>
        </DialogDescription>
      </DialogHeader>
      <pre
        ref={(element) => {
          output = element;
        }}
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard users scroll it
        tabindex="0"
        role="log"
        aria-label="Output"
        class="bg-muted h-64 overflow-auto rounded-lg p-3 text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap"
      >
        <For each={props.log.lines}>
          {(line) => <div class={lineClass[line.type]}>{line.text}</div>}
        </For>
      </pre>
      <Show
        when={
          !props.isRunning && needsPassword(props.log) && props.plan.terminal
        }
      >
        {(command) => (
          <div class="grid gap-2">
            <p>It needs your password. Run this in a terminal:</p>
            <TerminalCommand text={command()} />
          </div>
        )}
      </Show>
      <DialogFooter>
        <Button disabled={props.isRunning} onClick={props.onClose}>
          Close
        </Button>
      </DialogFooter>
    </>
  );
};
