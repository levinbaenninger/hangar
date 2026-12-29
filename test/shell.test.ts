import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";

import { Machine } from "../src/cli/system/machine.ts";
import { Shell } from "../src/cli/system/shell.ts";

const machine = Layer.succeed(
  Machine,
  Machine.of({
    appFolders: { own: "", shared: "" },
    at: (path) => path,
    bins: ["/usr/bin", "/bin"],
    home: "/",
    host: "test",
    interop: "/run/WSL/1_interop",
    isMac: false,
    standIns: { tailscale: "/bin/echo" },
    startedBy: "",
  })
);

const layer = Shell.layer.pipe(
  Layer.provide(machine),
  Layer.provide(NodeServices.layer)
);

describe("running programs", () => {
  it.effect("takes the one from Windows where Linux has none", () =>
    Effect.gen(function* () {
      const output = yield* Shell.use((shell) =>
        shell.read("tailscale", "status")
      );

      expect(output).toBe("status\n");
    }).pipe(Effect.provide(layer))
  );

  it.effect("reaches Windows without the terminal it was started from", () =>
    Effect.gen(function* () {
      const output = yield* Shell.use((shell) =>
        shell.read("printenv", "WSL_INTEROP")
      );

      expect(output).toBe("/run/WSL/1_interop\n");
    }).pipe(Effect.provide(layer))
  );

  it.effect("hides what T3 Code sets for its own sessions", () =>
    Effect.gen(function* () {
      process.env.CLAUDE_CODE_PLUGIN_DIRS = "/plugin";
      const output = yield* Shell.use((shell) => shell.read("env"));

      expect(output).not.toContain("CLAUDE_CODE_PLUGIN_DIRS");
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          delete process.env.CLAUDE_CODE_PLUGIN_DIRS;
        })
      ),
      Effect.provide(layer)
    )
  );
});
