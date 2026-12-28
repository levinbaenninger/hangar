import { useAtom } from "@effect/atom-solid";
import { Cause, Option } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";
import { For, Show, createEffect, createMemo } from "solid-js";

import { Button } from "./components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog.tsx";
import { Spinner } from "./components/ui/spinner.tsx";
import { toast } from "./components/ui/toast.tsx";
import { why as messageOf } from "./decide.ts";
import { usePanel } from "./panel.ts";
import { emptyLog, planAtom, taskAtom } from "./state.ts";
import type { LogLine, Plan } from "./state.ts";
import { Command } from "./tips.tsx";

const lineClass: Record<LogLine["type"], string> = {
  command: "mt-3 font-medium text-foreground first:mt-0",
  failure: "text-destructive",
  output: "text-muted-foreground",
};

const warnBeforeClosing = (event: BeforeUnloadEvent) => {
  event.preventDefault();
};

const Question = (props: {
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

/** Asks before a task, shows it while it runs, and stays when it failed. */
export const TaskDialog = () => {
  const [result, run] = useAtom(() => taskAtom);
  const [plan, setPlan] = useAtom(() => planAtom);
  const panel = usePanel();
  const running = () => result().waiting;
  const isAsking = () => !running() && AsyncResult.isInitial(result());
  const log = createMemo(() =>
    Option.getOrElse(AsyncResult.value(result()), () => emptyLog)
  );
  const error = createMemo(() => {
    const now = result();
    return AsyncResult.isFailure(now) && !running()
      ? Cause.squash(now.cause)
      : undefined;
  });
  const why = () => {
    const found = error();
    if (found !== undefined) {
      return messageOf(found);
    }
    const steps = log().failed.length;
    return steps === 1 ? "One step failed." : `${steps} steps failed.`;
  };
  const needsPassword = () =>
    log().lines.some(({ text }) =>
      /(?:password|terminal) is required/u.test(text)
    );
  const close = () => {
    run(Atom.Reset);
    setPlan(undefined);
  };
  let output: HTMLPreElement | undefined;

  createEffect(
    () => log().lines.length,
    () => {
      output?.scrollTo({ top: output.scrollHeight });
    }
  );
  // Closing the page would stop the task halfway.
  createEffect(running, (isRunning) => {
    if (isRunning) {
      addEventListener("beforeunload", warnBeforeClosing);
    }
    return () => {
      removeEventListener("beforeunload", warnBeforeClosing);
    };
  });
  // What went well needs no dialog any more.
  createEffect(
    () =>
      !running() && log().finished && log().failed.length === 0
        ? plan()?.done
        : undefined,
    (done) => {
      if (done !== undefined) {
        toast.success(done);
        close();
        // What the side panel was about is gone, or listed elsewhere now.
        if (panel.openId() !== "") {
          panel.close();
        }
      }
    }
  );

  return (
    <Dialog
      open={plan() !== undefined}
      onOpenChange={(isOpen) => {
        if (!isOpen && !running()) {
          close();
        }
      }}
    >
      <DialogContent
        class={isAsking() ? "sm:max-w-md" : "sm:max-w-2xl"}
        showCloseButton={false}
      >
        <Show when={plan()}>
          {(current) => (
            <Show
              when={!isAsking()}
              fallback={
                <Question
                  plan={current()}
                  onCancel={close}
                  onConfirm={() => {
                    run(current().task);
                  }}
                />
              }
            >
              <DialogHeader>
                <DialogTitle class="flex items-center gap-2">
                  <Show when={running()} fallback={current().failed}>
                    <Spinner /> {current().doing}
                  </Show>
                </DialogTitle>
                <DialogDescription>
                  <Show when={running()} fallback={why()}>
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
                <For each={log().lines}>
                  {(line) => (
                    <div class={lineClass[line.type]}>{line.text}</div>
                  )}
                </For>
              </pre>
              <Show when={!running() && needsPassword() && current().terminal}>
                {(command) => (
                  <div class="grid gap-2">
                    <p>It needs your password. Run this in a terminal:</p>
                    <Command text={command()} />
                  </div>
                )}
              </Show>
              <DialogFooter>
                <Button disabled={running()} onClick={close}>
                  Close
                </Button>
              </DialogFooter>
            </Show>
          )}
        </Show>
      </DialogContent>
    </Dialog>
  );
};
