import { useAtomSet } from "@effect/atom-solid";
import { Effect, Stream } from "effect";
import { Atom } from "effect/reactivity";

import type { Task } from "../../shared/domain.ts";
import { HangarClient } from "../state/client.ts";
import { networkKeys } from "../state/network.ts";
import { overviewKeys } from "../state/overview.ts";
import { addToLog, emptyLog } from "./log.ts";
import type { Plan } from "./plans.ts";

/** What the dialog asks about, does, or has done. */
export const planAtom = Atom.make<Plan | undefined>(undefined).pipe(
  Atom.keepAlive
);

/** Runs a task and collects what it says. */
export const taskAtom = HangarClient.runtime
  .fn(
    (task: Task) =>
      Stream.unwrap(
        HangarClient.use((client) =>
          Effect.succeed(client("Perform", { task }))
        )
      ).pipe(Stream.scan(() => emptyLog, addToLog)),
    { reactivityKeys: [...overviewKeys, ...networkKeys] }
  )
  .pipe(Atom.keepAlive);

/** Asks first when the plan has a question, or starts right away. */
export const useStart = () => {
  const setPlan = useAtomSet(() => planAtom);
  const run = useAtomSet(() => taskAtom);
  return (plan: Plan) => {
    setPlan(plan);
    if (!plan.ask) {
      run(plan.task);
    }
  };
};
