import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Ref } from "effect";
import { TestClock } from "effect/testing";

import { Network } from "../src/cli/network/network.ts";
import { parseSs } from "../src/cli/network/ports.ts";
import { settingFlags } from "../src/cli/network/settings.ts";
import { makeMachine } from "./fixture.ts";

const shares = "~/.config/mise/shares.toml";

describe("what other machines can open", () => {
  it.effect("tells a localhost port from a reachable one", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const network = yield* Network.use((service) => service.overview).pipe(
        Effect.provide(machine.layer)
      );

      expect(network.ports).toStrictEqual([
        {
          isApp: true,
          isOnLan: true,
          port: 3773,
          program: "T3 Code",
          url: "http://mac:3773",
        },
        {
          isApp: false,
          isOnLan: false,
          port: 5173,
          program: "facet (node)",
          url: null,
        },
      ]);
      expect(network.shares.map((share) => share.url)).toStrictEqual([
        "https://mac.tail1.ts.net",
      ]);
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("finds the ports of Linux, without those of the system", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine({
        answers: {
          "ps -o pid=,comm= -p 4000001,4000002":
            "4000001 /usr/bin/node\n4000002 /usr/sbin/sshd\n",
          "ss -Htlnp": `LISTEN 0 511 127.0.0.1:5173 0.0.0.0:* users:(("node",pid=4000001,fd=3))
LISTEN 0 511 100.0.0.1:8080 0.0.0.0:* users:(("node",pid=4000001,fd=4))
LISTEN 0 511 [::]:22 [::]:* users:(("sshd",pid=4000002,fd=4))`,
        },
        isMac: false,
      });
      const { ports } = yield* Network.use((network) => network.overview).pipe(
        Effect.provide(machine.layer)
      );
      const node = { isApp: false, isOnLan: false, program: "node" };

      expect(ports).toStrictEqual([
        { ...node, port: 5173, url: null },
        { ...node, port: 8080, url: "http://mac:8080" },
      ]);
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it("reads the listeners of Linux, and skips other users' programs", () => {
    const output = `LISTEN 0 511 127.0.0.1:35631 0.0.0.0:* users:(("cloudflared",pid=12,fd=3))
LISTEN 0 4096 127.0.0.53%lo:53 0.0.0.0:*
LISTEN 0 511 [::]:22 [::]:* users:(("sshd",pid=9,fd=4))`;

    expect(parseSs(output)).toStrictEqual([
      { addresses: ["127.0.0.1"], pid: 12, port: 35_631 },
      { addresses: ["::"], pid: 9, port: 22 },
    ]);
  });
});

describe("sharing a port", () => {
  it.effect("shares it, remembers it, and forgets it again", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* Effect.gen(function* () {
        const network = yield* Network;

        expect(yield* network.share(5173, "http")).toBe("http://mac:5173");
        expect(yield* Ref.get(machine.ran)).toStrictEqual([
          "tailscale serve --yes --bg --http=5173 5173",
        ]);
        expect(yield* machine.read(shares)).toContain('[mac]\n5173 = "http"\n');

        yield* network.stopSharing(5173);

        expect(yield* machine.read(shares)).not.toContain("5173");
      }).pipe(Effect.provide(machine.layer));
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("leaves a share that something else made alone", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const error = yield* Network.use((network) =>
        network.share(443, "https")
      ).pipe(Effect.provide(machine.layer), Effect.flip);

      expect(error.message).toContain("opens port 3773");
      expect(yield* Ref.get(machine.ran)).toStrictEqual([]);
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("does not stop a share that something else made", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const error = yield* Network.use((network) =>
        network.stopSharing(443)
      ).pipe(Effect.provide(machine.layer), Effect.flip);

      expect(error.message).toContain("was not shared by Hangar");
      expect(yield* Ref.get(machine.ran)).toStrictEqual([]);
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("leaves the same port of another machine on the list", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* machine.write(
        shares,
        '[mac]\n5173 = "http"\n\n[server]\n5173 = "http"\n'
      );
      yield* Network.use((network) => network.stopSharing(5173)).pipe(
        Effect.provide(machine.layer)
      );

      expect(yield* machine.read(shares)).toBe(
        '[mac]\n\n[server]\n5173 = "http"\n'
      );
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("does not share what is reachable already", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const error = yield* Network.use((network) =>
        network.share(3773, "http")
      ).pipe(Effect.provide(machine.layer), Effect.flip);

      expect(error.message).toContain("http://mac:3773");
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("knows which ports of this machine to bring back", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* machine.write(
        shares,
        '[mac]\n443 = "https"\n8080 = "http"\n\n[server]\n9000 = "http"\n'
      );
      const missing = yield* Network.use((network) => network.missing).pipe(
        Effect.provide(machine.layer)
      );

      expect(missing).toStrictEqual([{ port: 8080, protocol: "http" }]);
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("the Tailscale key", () => {
  it.effect("warns only when it expires within two weeks", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      const expiring = Network.use((network) => network.expiring).pipe(
        Effect.provide(machine.layer)
      );
      // The key expires ten days after the epoch, where the test clock starts.
      yield* TestClock.adjust("1 day");

      expect(yield* expiring).toStrictEqual([
        expect.stringContaining("in 9 days"),
      ]);

      yield* machine.write(
        "~/.cache/hangar/key-expiry.json",
        JSON.stringify({ checkedAt: 86_400_000, expiry: null })
      );

      expect(yield* expiring).toStrictEqual([]);
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it("names every changed setting, as tailscale up demands", () => {
    const defaults = {
      AdvertiseRoutes: null,
      ControlURL: "https://controlplane.tailscale.com",
      CorpDNS: true,
      ExitNodeID: "",
      Hostname: "",
      OperatorUser: null,
      RouteAll: false,
    };

    expect(settingFlags(defaults)).toStrictEqual([]);
    expect(
      settingFlags({
        ...defaults,
        ExitNodeAllowLANAccess: true,
        ExitNodeID: "n1",
        RouteAll: true,
      })
    ).toStrictEqual([
      "--accept-routes",
      "--exit-node=n1",
      "--exit-node-allow-lan-access",
    ]);
    expect(
      settingFlags({
        ...defaults,
        AdvertiseRoutes: ["0.0.0.0/0", "::/0", "10.0.0.0/8"],
        CorpDNS: false,
        Hostname: "c-3po",
        OperatorUser: "levin",
      })
    ).toStrictEqual([
      "--accept-dns=false",
      "--advertise-exit-node",
      "--advertise-routes=10.0.0.0/8",
      "--hostname=c-3po",
      "--operator=levin",
    ]);
  });

  it.effect("switches a setting off that tailscale up would refuse", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine();
      yield* Network.use((network) => network.renew).pipe(
        Effect.provide(machine.layer)
      );

      expect(yield* Ref.get(machine.ran)).toStrictEqual([
        "tailscale set --exit-node-allow-lan-access=false",
        "tailscale up --force-reauth --accept-routes",
        "tailscale set --exit-node-allow-lan-access=true",
      ]);
    }).pipe(Effect.provide(NodeServices.layer))
  );
});
