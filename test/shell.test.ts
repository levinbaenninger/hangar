import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";

import { Machine } from "../src/cli/machine.ts";
import { Shell } from "../src/cli/shell.ts";

const machine = Layer.succeed(
  Machine,
  Machine.of({
    appFolders: { own: "", shared: "" },
    at: (path) => path,
    bins: ["/usr/bin", "/bin"],
    home: "/",
    host: "test",
    isMac: false,
    standIns: { tailscale: "/bin/echo" },
    startedBy: "",
  })
);

describe("running programs", () => {
  it.effect("takes the one from Windows where Linux has none", () =>
    Effect.gen(function* () {
      const output = yield* Shell.use((shell) =>
        shell.read("tailscale", "status")
      );

      expect(output).toBe("status\n");
    }).pipe(
      Effect.provide(
        Shell.layer.pipe(
          Layer.provide(machine),
          Layer.provide(NodeServices.layer)
        )
      )
    )
  );
});
