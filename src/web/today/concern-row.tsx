import { useAtomValue } from "@effect/atom-solid";
import { Show } from "solid-js";

import { ActionRow, RowIcon } from "../components/action-row.tsx";
import { Button, buttonVariants } from "../components/ui/button.tsx";
import { missingAtom } from "../state/overview.ts";
import { pagePaths } from "../state/pages.ts";
import { installPlan, removePlan } from "../tasks/plans.ts";
import { useStart } from "../tasks/start.ts";
import type { Concern } from "./concerns.ts";

export const ConcernRow = (props: { readonly concern: Concern }) => {
  const missing = useAtomValue(() => missingAtom);
  const start = useStart();
  return (
    <li>
      <ActionRow
        about={props.concern.about}
        hint={props.concern.about}
        title={props.concern.title}
        icon={<RowIcon name={props.concern.page} look="warning" />}
      >
        <Show when={props.concern.action === "install"}>
          <Button
            size="sm"
            variant="ghost"
            class="text-muted-foreground"
            onClick={() => {
              start(removePlan(missing()));
            }}
          >
            Take off the list
          </Button>
          <Button
            size="sm"
            onClick={() => {
              start(installPlan);
            }}
          >
            Install
          </Button>
        </Show>
        <Show when={props.concern.action === "machines"}>
          <a
            href={pagePaths.machines}
            class={buttonVariants({ size: "sm", variant: "outline" })}
          >
            Renew
          </a>
        </Show>
      </ActionRow>
    </li>
  );
};
