import { useAtomSet, useAtomValue } from "@effect/atom-solid";
import { For } from "solid-js";

import { profileTitle } from "../../shared/domain.ts";
import type { Item } from "../../shared/domain.ts";
import { ToggleButton } from "../components/toggle-button.tsx";
import { useChange } from "../state/change.ts";
import { HangarClient } from "../state/client.ts";
import { overviewKeys, profilesAtom } from "../state/overview.ts";

const assignAtom = HangarClient.mutation("Assign");

/** Which machines an app or tool is for. */
export const ItemProfile = (props: { readonly item: Item }) => {
  const profiles = useAtomValue(() => profilesAtom);
  const assign = useAtomSet(() => assignAtom, { mode: "promise" });
  const { isBusy, run } = useChange();
  const choices = () => [null, ...profiles().all];
  return (
    <fieldset class="-mx-1 flex flex-wrap items-center gap-0.5">
      <legend class="text-muted-foreground mb-1.5 px-1">For</legend>
      <For each={choices()} keyed={(profile) => profile ?? ""}>
        {(profile) => (
          <ToggleButton
            isOn={props.item.profile === profile()}
            disabled={isBusy()}
            onClick={() => {
              const { kind, name } = props.item;
              void run(async () => {
                await assign({
                  payload: { item: { kind, name }, profile: profile() },
                  reactivityKeys: overviewKeys,
                });
              });
            }}
          >
            {profile() === null
              ? "Every machine"
              : profileTitle(profile() ?? "")}
          </ToggleButton>
        )}
      </For>
    </fieldset>
  );
};
