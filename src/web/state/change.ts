import { createSignal } from "solid-js";

import { toast } from "../components/ui/toast.tsx";
import { messageOf } from "../format.ts";

/** Runs one change at a time, and says when it did not work. */
export const useChange = () => {
  const [isBusy, setBusy] = createSignal(false);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      toast.error("That did not work", { description: messageOf(error) });
    }
    setBusy(false);
  };
  return { isBusy, run };
};
