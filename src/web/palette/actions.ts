import { useAtomValue } from "@effect/atom-solid";
import { createMemo } from "solid-js";

import { otherTheme, setTheme, theme } from "../app/theme.ts";
import { localPorts } from "../machines/addresses.ts";
import { useSharing, networkAtom } from "../state/network.ts";
import { missingAtom } from "../state/overview.ts";
import { useRefresh } from "../state/refresh.ts";
import { latest } from "../state/results.ts";
import { installPlan } from "../tasks/plans.ts";
import { useStart } from "../tasks/start.ts";
import type { Action } from "./search.ts";

/** Everything the palette can do, apart from showing something. */
export const useActions = () => {
  const missing = useAtomValue(() => missingAtom);
  const network = useAtomValue(() => networkAtom);
  const start = useStart();
  const refresh = useRefresh();
  const sharing = useSharing();
  return createMemo((): readonly Action[] => {
    const known = latest(network());
    const other = otherTheme();
    return [
      ...(missing().length === 0
        ? []
        : [
            {
              icon: "tool",
              id: "install",
              run: () => {
                start(installPlan);
              },
              title: "Install what's missing",
            } satisfies Action,
          ]),
      {
        icon: "refresh",
        id: "refresh",
        run: refresh.refresh,
        title: "Check again",
        words: "refresh reload",
      },
      {
        icon: other.icon,
        id: "theme",
        run: () => {
          setTheme(other.name);
        },
        title: other.title,
        words: "theme mode appearance",
      },
      ...(theme() === "system"
        ? []
        : [
            {
              icon: "machines",
              id: "theme-system",
              run: () => {
                setTheme("system");
              },
              title: "Theme of the system",
              words: "theme mode appearance automatic",
            } satisfies Action,
          ]),
      ...(known ? localPorts(known, false) : []).map(
        ({ port, program }): Action => ({
          icon: "machines",
          id: `share ${port}`,
          note: program,
          run: () => {
            sharing.share(port);
          },
          title: `Share port ${port}`,
        })
      ),
      ...(known?.shares ?? [])
        .filter(({ machine, onList }) => onList && machine === known?.name)
        .map(({ port, program }): Action => ({
          icon: "machines",
          id: `stop ${port}`,
          note: program,
          run: () => {
            sharing.stop(port);
          },
          title: `Stop sharing port ${port}`,
        })),
    ];
  });
};
