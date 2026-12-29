import { Effect, Stream } from "effect";
import { Atom } from "effect/reactivity";

import { leavePath, tokenHeader } from "../../shared/rpc.ts";
import { HangarClient, token } from "./client.ts";
import { latest } from "./results.ts";

interface Connection {
  readonly isOpen: boolean;
  /** Why edits are not being saved or pushed. */
  readonly problems: readonly string[];
}

/** A new server has a new token, and only a reload gets that. */
const reloadIfRestarted = Effect.tryPromise(async () => {
  const response = await fetch("/");
  const page = await response.text();
  if (page.includes('name="hangar-token"') && !page.includes(token)) {
    location.reload();
  }
}).pipe(Effect.ignore);

/**
 * Tells the server that a page is open, and hears about the files. After a lost
 * connection it tries again for as long as the page is open.
 */
export const connectionAtom = HangarClient.runtime
  .atom(
    Stream.unwrap(
      HangarClient.use((client) =>
        Effect.succeed(client("SyncProblems", undefined))
      )
    ).pipe(
      Stream.map((problems): Connection => ({ isOpen: true, problems })),
      Stream.catchCause(() => Stream.empty),
      Stream.concat(Stream.make<[Connection]>({ isOpen: false, problems: [] })),
      Stream.concat(
        Stream.fromEffectDrain(
          reloadIfRestarted.pipe(Effect.andThen(Effect.sleep("2 seconds")))
        )
      ),
      Stream.forever
    )
  )
  .pipe(Atom.keepAlive, Atom.map(latest));

addEventListener("pagehide", () => {
  void fetch(leavePath, {
    headers: { [tokenHeader]: token },
    keepalive: true,
    method: "POST",
  });
});
