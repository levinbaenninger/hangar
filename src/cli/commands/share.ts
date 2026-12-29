import { Console, Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { PortNumber } from "../../shared/domain.ts";
import { Network } from "../network/network.ts";

const port = Argument.Int("port").pipe(
  Argument.withDescription("The local port, like 5173"),
  Argument.withSchema(PortNumber)
);

export const share = Command.make(
  "share",
  {
    https: Flag.Boolean("https").pipe(
      Flag.withDescription("Use HTTPS, under the full machine name"),
      Flag.withDefault(false)
    ),
    port,
  },
  Effect.fn("share")(function* (input) {
    const network = yield* Network;
    const url = yield* network.share(
      input.port,
      input.https ? "https" : "http"
    );
    yield* Console.log(
      `${url}\nYour other machines can open this now, also after a restart. Stop with: hangar unshare ${input.port}`
    );
  })
).pipe(
  Command.withDescription(
    "Let your other machines open a local port, through Tailscale"
  )
);

export const unshare = Command.make(
  "unshare",
  { port },
  Effect.fn("unshare")(function* (input) {
    const network = yield* Network;
    yield* network.stopSharing(input.port);
    yield* Console.log(`Port ${input.port} is no longer shared.`);
  })
).pipe(Command.withDescription("Stop sharing a port"));

export const renew = Command.make("renew", {}, () =>
  Network.use((network) => network.renew).pipe(
    Effect.andThen(Console.log("Renewed."))
  )
).pipe(Command.withDescription("Renew this machine's Tailscale key"));
