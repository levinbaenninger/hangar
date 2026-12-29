import { Clock, Console, Effect, FileSystem, Schema } from "effect";

import { daysUntil } from "../../shared/domain.ts";
import { HangarError } from "../../shared/rpc.ts";
import { Machine } from "../system/machine.ts";
import { Shell, describe } from "../system/shell.ts";
import type { Command } from "../system/shell.ts";
import { lanAccess, needsExitNode, settingFlags } from "./settings.ts";
import { makeTailscale } from "./tailscale.ts";

const KeyCheck = Schema.fromJsonString(
  Schema.Struct({
    checkedAt: Schema.Finite,
    expiry: Schema.NullOr(Schema.Finite),
  })
);
const halfDay = 43_200_000;

/** The key that keeps this machine on Tailscale, which expires after a while. */
export const makeKey = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const machine = yield* Machine;
  const shell = yield* Shell;
  const tailscale = yield* makeTailscale;
  const file = machine.at("~/.cache/hangar/key-expiry.json");

  /** Every new terminal asks for this, and asking Tailscale takes half a second. */
  const expiry = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const known = yield* fs
      .readFileString(file)
      .pipe(Effect.flatMap(Schema.decodeEffect(KeyCheck)), Effect.option);
    if (known._tag === "Some" && now - known.value.checkedAt < halfDay) {
      return known.value.expiry;
    }
    const { keyExpiry } = (yield* tailscale.connection).self;
    const content = JSON.stringify({ checkedAt: now, expiry: keyExpiry });
    yield* fs
      .makeDirectory(machine.at("~/.cache/hangar"), { recursive: true })
      .pipe(Effect.andThen(fs.writeFileString(file, content)), Effect.ignore);
    return keyExpiry;
  });

  const expiring = Effect.gen(function* () {
    const days = daysUntil(yield* expiry, yield* Clock.currentTimeMillis);
    return days > 14
      ? []
      : [
          `this machine drops off Tailscale in ${days} days; run \`hangar renew\``,
        ];
  }).pipe(Effect.orElseSucceed((): readonly string[] => []));

  const renew = Effect.gen(function* () {
    if (process.env.SSH_CONNECTION !== undefined) {
      return yield* new HangarError({
        message:
          "renewing cuts the connection, and with it this SSH session. Run it on the machine itself, or turn off key expiry at https://login.tailscale.com/admin/machines",
      });
    }
    const prefs = yield* tailscale.prefs;
    const mayChange =
      machine.isMac ||
      "tailscale" in machine.standIns ||
      process.getuid?.() === 0 ||
      (prefs.OperatorUser ?? "") !== "";
    const run = (...args: readonly string[]) => {
      const command: Command = mayChange
        ? ["tailscale", ...args]
        : ["sudo", "tailscale", ...args];
      return Console.log(`$ ${describe(command)}`).pipe(
        Effect.andThen(shell.attached(...command))
      );
    };
    const signIn = run("up", "--force-reauth", ...settingFlags(prefs));
    const worked = yield* needsExitNode(prefs)
      ? Effect.acquireUseRelease(
          run("set", `${lanAccess}=false`),
          () => signIn,
          () => run("set", `${lanAccess}=true`)
        )
      : signIn;
    // The next terminal should not warn about the old key.
    yield* fs.remove(file, { force: true }).pipe(Effect.ignore);
    if (!worked) {
      return yield* new HangarError({ message: "the key was not renewed" });
    }
  });

  return { expiring, renew };
});
