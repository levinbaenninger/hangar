import { useAtomSet } from "@effect/atom-solid";
import { Atom } from "effect/reactivity";

import { toast } from "../components/ui/toast.tsx";
import { useChange } from "./change.ts";
import { HangarClient } from "./client.ts";

/** Calls that change what is shared name these keys, so it is loaded again. */
export const networkKeys = ["network"];

export const networkAtom = HangarClient.query("Network", undefined, {
  reactivityKeys: networkKeys,
}).pipe(Atom.keepAlive);

const shareAtom = HangarClient.mutation("SharePort");
const stopSharingAtom = HangarClient.mutation("StopSharing");

/** Shares ports of this machine, and says how it went. */
export const useSharing = () => {
  const share = useAtomSet(() => shareAtom, { mode: "promise" });
  const stop = useAtomSet(() => stopSharingAtom, { mode: "promise" });
  const { isBusy, run } = useChange();
  return {
    isBusy,
    share: (port: number) => {
      void run(async () => {
        const url = await share({
          payload: { port },
          reactivityKeys: networkKeys,
        });
        toast.success(`Shared as ${url}`);
      });
    },
    stop: (port: number) => {
      void run(async () => {
        await stop({ payload: { port }, reactivityKeys: networkKeys });
        toast.success(`Port ${port} is no longer shared`);
      });
    },
  };
};
