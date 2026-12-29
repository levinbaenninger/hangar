import { Match, Show, Switch } from "solid-js";

import type { OtherApp } from "../../shared/domain.ts";
import { Button } from "../components/ui/button.tsx";
import { moveCommand, movePlan } from "../tasks/plans.ts";
import { useStart } from "../tasks/start.ts";
import { appFacts } from "./facts.ts";
import { Facts, Rule, CommandPart } from "./parts.tsx";

/** An app that Homebrew did not install, and how it could take over. */
export const AppDetail = (props: { readonly app: OtherApp }) => {
  const start = useStart();
  return (
    <>
      <Show when={props.app.cask?.about}>{(about) => <p>{about()}</p>}</Show>
      <Show when={props.app.cask}>
        {(found) => (
          <Switch
            fallback={
              <Button
                onClick={() => {
                  start(movePlan([props.app]));
                }}
              >
                Move to Homebrew
              </Button>
            }
          >
            <Match when={found().hurdle}>
              {(hurdle) => (
                <p class="text-muted-foreground">
                  Can't move to Homebrew yet. {hurdle()}
                </p>
              )}
            </Match>
            <Match when={found().needsTerminal}>
              <CommandPart
                title="Move to Homebrew"
                command={moveCommand(props.app.name)}
                note={`${found().change} It asks for your password.`}
              />
            </Match>
          </Switch>
        )}
      </Show>
      <Rule />
      <Facts facts={appFacts(props.app)} />
    </>
  );
};
