import { RegistryContext } from "@effect/atom-solid";
import { Cause, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { Atom } from "effect/reactivity";
import { createMemo, from, useContext } from "solid-js";

/** What is known so far, also while it is loaded again. */
export const latest = <A, E>(result: AsyncResult.AsyncResult<A, E>) =>
  Option.getOrUndefined(AsyncResult.value(result));

/**
 * The value of an atom that is still loading, the way Solid expects it:
 * `<Loading>` shows its fallback until there is one, `<Errored>` a failure.
 */
export const useSettled = <A, E>(
  atom: () => Atom.Atom<AsyncResult.AsyncResult<A, E>>
) => {
  const registry = useContext(RegistryContext);
  return createMemo(() => {
    const source = atom();
    return from<A>((push, fail) =>
      registry.subscribe(
        source,
        (result) => {
          if (AsyncResult.isSuccess(result)) {
            push(result.value);
          } else if (AsyncResult.isFailure(result) && !result.waiting) {
            fail(Cause.squash(result.cause));
          }
        },
        { immediate: true }
      )
    );
  });
};
