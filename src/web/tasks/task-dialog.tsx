import { useAtom } from "@effect/atom-solid";
import { Cause } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";
import { Match, Show, Switch, createEffect, createMemo } from "solid-js";

import { NotAllowed } from "../../shared/rpc.ts";
import { Dialog, DialogContent } from "../components/ui/dialog.tsx";
import { toast } from "../components/ui/toast.tsx";
import { messageOf } from "../format.ts";
import { usePanel } from "../state/address.ts";
import { latest } from "../state/results.ts";
import { Blocked } from "./blocked.tsx";
import { failedSteps, emptyLog } from "./log.ts";
import { Progress } from "./progress.tsx";
import { Question } from "./question.tsx";
import { planAtom, taskAtom } from "./start.ts";

const warnBeforeClosing = (event: BeforeUnloadEvent) => {
  event.preventDefault();
};

/** Asks before a task, shows it while it runs, and stays when it failed. */
export const TaskDialog = () => {
  const [result, run] = useAtom(() => taskAtom);
  const [plan, setPlan] = useAtom(() => planAtom);
  const panel = usePanel();
  const running = () => result().waiting;
  const isAsking = () => !running() && AsyncResult.isInitial(result());
  const log = createMemo(() => latest(result()) ?? emptyLog);
  const error = createMemo(() => {
    const now = result();
    return AsyncResult.isFailure(now) && !running()
      ? Cause.squash(now.cause)
      : undefined;
  });
  const why = () => {
    const found = error();
    return found === undefined ? failedSteps(log()) : messageOf(found);
  };
  /** The app that macOS keeps from changing others, if that was the reason. */
  const blocked = () => {
    const found = error();
    return found instanceof NotAllowed ? found : undefined;
  };
  const close = () => {
    run(Atom.Reset);
    setPlan(undefined);
  };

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
        class={isAsking() || blocked() ? "sm:max-w-md" : "sm:max-w-2xl"}
        showCloseButton={false}
      >
        <Show when={plan()}>
          {(current) => (
            <Switch
              fallback={
                <Progress
                  plan={current()}
                  log={log()}
                  isRunning={running()}
                  why={why()}
                  onClose={close}
                />
              }
            >
              <Match when={isAsking()}>
                <Question
                  plan={current()}
                  onCancel={close}
                  onConfirm={() => {
                    run(current().task);
                  }}
                />
              </Match>
              <Match when={blocked()}>
                {(found) => (
                  <Blocked
                    app={found().app}
                    terminal={current().terminal}
                    onCancel={close}
                    onRetry={() => {
                      run(current().task);
                    }}
                  />
                )}
              </Match>
            </Switch>
          )}
        </Show>
      </DialogContent>
    </Dialog>
  );
};
