import { Match, Show, Switch } from "solid-js";

import type { Item } from "../../shared/domain.ts";
import { Button } from "../components/ui/button.tsx";
import { canKeep } from "../state/choices.ts";
import { useDecide } from "../state/decide.ts";
import { installPlan, removePlan } from "../tasks/plans.ts";
import { useStart } from "../tasks/start.ts";
import { ContentsPart } from "./contents.tsx";
import { canChooseMachines, itemFacts, readable } from "./facts.ts";
import { ItemProfile } from "./item-profile.tsx";
import { Facts, Rule } from "./parts.tsx";

/** What to do about it now, if anything. */
const Actions = (props: { readonly item: Item }) => {
  const decide = useDecide();
  const start = useStart();
  const whyNot = () =>
    typeof props.item.keep === "string" ? props.item.keep : undefined;
  return (
    <Switch>
      <Match when={props.item.state === "unlisted"}>
        <div class="grid gap-2.5">
          <div class="grid max-w-85 auto-cols-fr grid-flow-col gap-2">
            <Show when={canKeep(props.item)}>
              <Button
                onClick={() => {
                  decide(props.item.title, [props.item], "keep");
                }}
              >
                Keep
              </Button>
            </Show>
            <Button
              variant="outline"
              onClick={() => {
                decide(props.item.title, [props.item], "ignore");
              }}
            >
              Ignore
            </Button>
          </div>
          <Show when={whyNot()}>
            {(reason) => <p class="text-muted-foreground">{reason()}</p>}
          </Show>
        </div>
      </Match>
      <Match when={props.item.state === "missing"}>
        <Button
          onClick={() => {
            start(installPlan);
          }}
        >
          Install
        </Button>
      </Match>
    </Switch>
  );
};

const RemoveButton = (props: { readonly item: Item }) => {
  const start = useStart();
  return (
    <Show when={props.item.remove}>
      {(kind) => (
        <Button
          variant={kind() === "uninstall" ? "destructive" : "outline"}
          size="sm"
          class="justify-self-start"
          onClick={() => {
            start(removePlan([props.item]));
          }}
        >
          {kind() === "uninstall" ? "Uninstall" : "Take off the list"}
        </Button>
      )}
    </Show>
  );
};

export const ItemDetail = (props: { readonly item: Item }) => (
  <>
    <Show when={props.item.about}>
      {(about) => <p class="leading-relaxed">{about()}</p>}
    </Show>
    <Actions item={props.item} />
    <Show when={itemFacts(props.item).length > 0}>
      <Show
        when={
          props.item.about !== "" ||
          props.item.state === "unlisted" ||
          props.item.state === "missing"
        }
      >
        <Rule />
      </Show>
      <Facts facts={itemFacts(props.item)} />
    </Show>
    <Show when={canChooseMachines(props.item)}>
      <ItemProfile item={props.item} />
    </Show>
    <RemoveButton item={props.item} />
    <Show when={readable(props.item)}>
      {(target) => (
        <>
          <Rule />
          <ContentsPart target={target()} />
        </>
      )}
    </Show>
  </>
);
