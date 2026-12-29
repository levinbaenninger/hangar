import { useAtomSet } from "@effect/atom-solid";
import { createSignal } from "solid-js";

import { toast } from "../components/ui/toast.tsx";
import { why } from "./decide.ts";
import { networkKeys, shareAtom, stopSharingAtom } from "./state.ts";

const reload = { reactivityKeys: networkKeys };

/** Shares ports of this machine, and says how it went. */
export const useSharing = () => {
  const share = useAtomSet(() => shareAtom, { mode: "promise" });
  const stop = useAtomSet(() => stopSharingAtom, { mode: "promise" });
  const [busy, setBusy] = createSignal(false);
  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    try {
      toast.success(await work());
    } catch (error) {
      toast.error("That did not work", { description: why(error) });
    }
    setBusy(false);
  };
  return {
    busy,
    share: (port: number) => {
      void run(async () => {
        const url = await share({ payload: { port }, ...reload });
        return `Shared as ${url}`;
      });
    },
    stop: (port: number) => {
      void run(async () => {
        await stop({ payload: { port }, ...reload });
        return `Port ${port} is no longer shared`;
      });
    },
  };
};
