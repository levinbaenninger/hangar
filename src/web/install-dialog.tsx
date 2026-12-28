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
import { emptyLog, installAtom } from "./state.ts";
import type { LogLine } from "./state.ts";

const lineClass: Record<LogLine["type"], string> = {
  command: "mt-3 font-medium text-foreground first:mt-0",
  failure: "text-destructive",
  output: "text-muted-foreground",
};

const summary = (failed: number) =>
  failed === 0
    ? "Everything on your list is installed."
    : `${failed === 1 ? "One step" : `${failed} steps`} failed. Run dot apply in a terminal to see why, or if it needs your password.`;

const warnBeforeClosing = (event: BeforeUnloadEvent) => {
  event.preventDefault();
};

/** Shows what is being installed, from the start until it is dismissed. */
export const InstallDialog = () => {
  const [result, install] = useAtom(() => installAtom);
  const running = () => result().waiting;
  const error = createMemo(() => {
    const now = result();
    return AsyncResult.isFailure(now) && !running()
      ? String(Cause.squash(now.cause))
      : undefined;
  });
  const log = createMemo(() =>
    Option.getOrElse(AsyncResult.value(result()), () => emptyLog)
  );
  let output: HTMLPreElement | undefined;

  createEffect(
    () => log().lines.length,
    () => {
      output?.scrollTo({ top: output.scrollHeight });
    }
  );
  // Closing the page would stop the installation halfway.
  createEffect(running, (isRunning) => {
    if (isRunning) {
      addEventListener("beforeunload", warnBeforeClosing);
    }
    return () => {
      removeEventListener("beforeunload", warnBeforeClosing);
    };
  });

  return (
    <Dialog
      open={running() || !AsyncResult.isInitial(result())}
      onOpenChange={(open) => {
        if (!open && !running()) {
          install(Atom.Reset);
        }
      }}
    >
      <DialogContent class="sm:max-w-2xl" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle class="flex items-center gap-2">
            <Show
              when={running()}
              fallback={
                error() === undefined ? "Finished" : "Could not install"
              }
            >
              <Spinner /> Installing what's missing
            </Show>
          </DialogTitle>
          <DialogDescription>
            <Show
              when={running()}
              fallback={error() ?? summary(log().failed.length)}
            >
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
          aria-label="Installation output"
          class="bg-muted h-80 overflow-auto rounded-lg p-3 text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap"
        >
          <For each={log().lines}>
            {(line) => <div class={lineClass[line.type]}>{line.text}</div>}
          </For>
        </pre>
        <DialogFooter>
          <Button
            disabled={running()}
            onClick={() => {
              install(Atom.Reset);
            }}
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
