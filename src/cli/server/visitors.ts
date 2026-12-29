import { Context, Deferred, Effect, Layer, Ref } from "effect";
import type { Duration, Scope } from "effect";

/** Knows how many pages are open, and when the last one is gone for good. */
export class Visitors extends Context.Service<
  Visitors,
  {
    /** Counts a page for as long as the scope is open. */
    readonly visit: Effect.Effect<void, never, Scope.Scope>;
    /** A page says goodbye. Without that, it lost its connection and may return. */
    readonly leave: Effect.Effect<void>;
    readonly allGone: Effect.Effect<void>;
  }
>()("hangar/cli/Visitors") {
  static readonly layer = Layer.effect(
    Visitors,
    Effect.gen(function* () {
      const gone = yield* Deferred.make<undefined>();
      const pages = yield* Ref.make(0);
      const farewells = yield* Ref.make(0);
      const scope = yield* Effect.scope;

      const stopIfEmpty = Ref.get(pages).pipe(
        Effect.flatMap((count) =>
          count === 0 ? Deferred.succeed(gone, undefined) : Effect.void
        )
      );
      const later = (wait: Duration.Input) =>
        Effect.sleep(wait).pipe(
          Effect.andThen(stopIfEmpty),
          Effect.forkIn(scope)
        );

      const closed = Effect.gen(function* () {
        yield* Ref.update(pages, (count) => count - 1);
        // A tab that lost its connection, asleep or frozen, may come back much
        // later. Reloading says goodbye too, so give the page time to come back.
        yield* Effect.sleep("4 seconds");
        const saidGoodbye = (yield* Ref.getAndSet(farewells, 0)) > 0;
        yield* later(saidGoodbye ? "4 seconds" : "12 hours");
      }).pipe(Effect.forkIn(scope));

      yield* later("10 minutes");
      return Visitors.of({
        allGone: Deferred.await(gone),
        leave: Ref.update(farewells, (count) => count + 1),
        visit: Effect.acquireRelease(
          Ref.update(pages, (count) => count + 1),
          () => closed
        ),
      });
    })
  );
}
