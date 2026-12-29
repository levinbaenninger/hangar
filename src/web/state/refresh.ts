import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-solid";

import { networkAtom } from "./network.ts";
import { decisionsAtom, overviewAtom } from "./overview.ts";

/** Looks at the machine again, and forgets what the page only assumed. */
export const useRefresh = () => {
  const overview = useAtomValue(() => overviewAtom);
  const network = useAtomValue(() => networkAtom);
  const refreshOverview = useAtomRefresh(() => overviewAtom);
  const refreshNetwork = useAtomRefresh(() => networkAtom);
  const setDecisions = useAtomSet(() => decisionsAtom);
  return {
    isBusy: () => overview().waiting || network().waiting,
    refresh: () => {
      setDecisions({});
      refreshOverview();
      refreshNetwork();
    },
  };
};
