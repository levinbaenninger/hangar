import { useAtomSet, useAtomValue } from "@effect/atom-solid";
import { For } from "solid-js";

import { profileTitle } from "../../shared/domain.ts";
import { ToggleButton } from "../components/toggle-button.tsx";
import { useChange } from "../state/change.ts";
import { HangarClient } from "../state/client.ts";
import { overviewKeys, profilesAtom } from "../state/overview.ts";

const saveProfilesAtom = HangarClient.mutation("UseProfiles");

/** What this machine is for. It can be several things at once. */
export const MachineProfiles = () => {
  const profiles = useAtomValue(() => profilesAtom);
  const save = useAtomSet(() => saveProfilesAtom, { mode: "promise" });
  const { isBusy, run } = useChange();
  return (
    <fieldset class="flex flex-wrap items-center gap-0.5">
      <legend class="sr-only">This machine is for</legend>
      <span aria-hidden="true" class="text-muted-foreground pr-1 pl-2">
        For
      </span>
      <For each={profiles().all} keyed={(profile) => profile}>
        {(profile) => {
          const isChosen = () => profiles().here.includes(profile());
          return (
            <ToggleButton
              isOn={isChosen()}
              disabled={isBusy()}
              onClick={() => {
                const { here } = profiles();
                const next = isChosen()
                  ? here.filter((one) => one !== profile())
                  : [...here, profile()];
                void run(async () => {
                  await save({
                    payload: { profiles: next },
                    reactivityKeys: overviewKeys,
                  });
                });
              }}
            >
              {profileTitle(profile())}
            </ToggleButton>
          );
        }}
      </For>
    </fieldset>
  );
};
