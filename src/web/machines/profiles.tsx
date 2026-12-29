import { useAtomSet, useAtomValue } from "@effect/atom-solid";
import { For, createSignal } from "solid-js";

import { profileTitle } from "../../shared/domain.ts";
import type { Item } from "../../shared/domain.ts";
import { Button } from "../components/ui/button.tsx";
import { toast } from "../components/ui/toast.tsx";
import { why } from "../state/decide.ts";
import {
  assignAtom,
  overviewKeys,
  profilesAtom,
  useProfilesAtom,
} from "../state/state.ts";

const reload = { reactivityKeys: overviewKeys };

/** Runs one change at a time, and says when it did not work. */
const useChange = () => {
  const [isBusy, setBusy] = createSignal(false);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      toast.error("That did not work", { description: why(error) });
    }
    setBusy(false);
  };
  return { isBusy, run };
};

const Choice = (props: {
  readonly label: string;
  readonly isChosen: boolean;
  readonly isBusy: boolean;
  readonly onClick: () => void;
}) => (
  <Button
    size="sm"
    variant={props.isChosen ? "secondary" : "ghost"}
    class={props.isChosen ? "" : "text-muted-foreground"}
    aria-pressed={props.isChosen ? "true" : "false"}
    disabled={props.isBusy}
    onClick={() => {
      props.onClick();
    }}
  >
    {props.label}
  </Button>
);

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
          <Choice
            label={
              profile() === null
                ? "Every machine"
                : profileTitle(profile() ?? "")
            }
            isChosen={props.item.profile === profile()}
            isBusy={isBusy()}
            onClick={() => {
              const { kind, name } = props.item;
              void run(async () => {
                await assign({
                  payload: { item: { kind, name }, profile: profile() },
                  ...reload,
                });
              });
            }}
          />
        )}
      </For>
    </fieldset>
  );
};

/** What this machine is for. It can be several things at once. */
export const MachineProfiles = () => {
  const profiles = useAtomValue(() => profilesAtom);
  const save = useAtomSet(() => useProfilesAtom, { mode: "promise" });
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
            <Choice
              label={profileTitle(profile())}
              isChosen={isChosen()}
              isBusy={isBusy()}
              onClick={() => {
                const { here } = profiles();
                const next = isChosen()
                  ? here.filter((one) => one !== profile())
                  : [...here, profile()];
                void run(async () => {
                  await save({ payload: { profiles: next }, ...reload });
                });
              }}
            />
          );
        }}
      </For>
    </fieldset>
  );
};
