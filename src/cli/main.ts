import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, Layer } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { Kind, PortNumber, Profile } from "../shared/domain.ts";
import { Skills } from "./agents/skills.ts";
import { Changes } from "./changes.ts";
import { Contents } from "./contents.ts";
import { Casks } from "./homebrew/casks.ts";
import { Inventory } from "./inventory.ts";
import { Lists } from "./lists/lists.ts";
import { Icons } from "./mac/icons.ts";
import { Permission } from "./mac/permission.ts";
import { Network } from "./network/network.ts";
import { open, serve } from "./server/server.ts";
import { Setup } from "./setup.ts";
import { Sync } from "./sync.ts";
import { Machine } from "./system/machine.ts";
import { Shell } from "./system/shell.ts";
import { listable } from "./terminal.ts";
import * as Terminal from "./terminal.ts";

const name = Argument.String("name").pipe(
  Argument.withDescription("The name as `dot` shows it")
);
const file = Argument.String("file").pipe(
  Argument.withDescription("A tracked file, like ~/.zshrc")
);

const kind = Flag.Literals("kind", Kind.literals).pipe(
  Flag.withDescription("Only this kind, when several share the name"),
  Flag.optional
);

const port = Argument.Int("port").pipe(
  Argument.withDescription("The local port, like 5173"),
  Argument.withSchema(PortNumber)
);

const dot = Command.make("dot", {}, () => Terminal.show).pipe(
  Command.withDescription(
    "Shows what is on this machine, and what should be. The lists are in ~/.config/mise: Brewfile, agents.toml and agents/mcp.toml. Only `dot remove` uninstalls something."
  ),
  Command.withSubcommands([
    Command.make(
      "open",
      {
        browser: Flag.Boolean("browser").pipe(
          Flag.withDescription("Open the page in the browser"),
          Flag.withDefault(true)
        ),
      },
      open
    ).pipe(
      Command.withDescription("Show everything on a page and decide there")
    ),
    Command.make("serve", {}, () => serve).pipe(
      Command.withDescription("Run the server behind dot open"),
      Command.unlisted
    ),
    Command.make(
      "list",
      {
        json: Flag.Boolean("json").pipe(
          Flag.withDescription("Everything that is known, for programs"),
          Flag.withDefault(false)
        ),
        kind: Argument.Literals("kind", listable).pipe(
          Argument.withDescription(`One of ${listable.join(", ")}`),
          Argument.optional
        ),
      },
      (input) => Terminal.list(input)
    ).pipe(
      Command.withDescription("List what is installed, tracked or missing")
    ),
    Command.make("add", { name }, (input) => Terminal.add(input.name)).pipe(
      Command.withDescription("Put something you installed on its list")
    ),
    Command.make(
      "assign",
      {
        names: Argument.String("name").pipe(
          Argument.withDescription("Apps or tools, as `dot` shows them"),
          Argument.variadic({ min: 1 })
        ),
        to: Flag.String("to").pipe(
          Flag.withDescription("A profile like work, or all for every machine")
        ),
      },
      (input) => Terminal.assign(input.names, input.to)
    ).pipe(Command.withDescription("Say which profile an app or tool is for")),
    Command.make(
      "profile",
      {
        profiles: Argument.String("profile").pipe(
          Argument.withDescription("What this machine is for, like work"),
          Argument.withSchema(Profile),
          Argument.variadic()
        ),
      },
      (input) => Terminal.profile(input.profiles)
    ).pipe(Command.withDescription("Show or set the profiles of this machine")),
    Command.make("ignore", { name }, (input) =>
      Terminal.ignore(input.name)
    ).pipe(Command.withDescription("Stop reporting something")),
    Command.make("remove", { kind, name }, (input) =>
      Terminal.remove(input.name, input.kind)
    ).pipe(
      Command.withDescription("Uninstall something and take it off its list")
    ),
    Command.make("move", { name }, (input) => Terminal.move(input.name)).pipe(
      Command.withDescription(
        "Let Homebrew take over an app that was downloaded by hand"
      )
    ),
    Command.make(
      "share",
      {
        https: Flag.Boolean("https").pipe(
          Flag.withDescription("Use HTTPS, under the full machine name"),
          Flag.withDefault(false)
        ),
        port,
      },
      (input) => Terminal.share(input.port, input.https ? "https" : "http")
    ).pipe(
      Command.withDescription(
        "Let your other machines open a local port, through Tailscale"
      )
    ),
    Command.make("unshare", { port }, (input) =>
      Terminal.unshare(input.port)
    ).pipe(Command.withDescription("Stop sharing a port")),
    Command.make("renew", {}, () => Terminal.renew).pipe(
      Command.withDescription("Renew this machine's Tailscale key")
    ),
    Command.make("apply", {}, () => Terminal.apply).pipe(
      Command.withDescription(
        "Install what is missing, sync the agent settings"
      )
    ),
    Command.make("update", {}, () => Terminal.update).pipe(
      Command.withDescription("Update skills, plugins and npm tools")
    ),
    Command.make("history", { file }, (input) =>
      Terminal.mise("history", "--path", input.file)
    ).pipe(Command.withDescription("Earlier versions of a file")),
    Command.make("undo", { file }, (input) =>
      Terminal.mise("rollback", input.file)
    ).pipe(Command.withDescription("Put back the previous version of a file")),
    Command.make("warn", {}, () => Terminal.warn).pipe(
      Command.withDescription(
        "Say what is about to go wrong; .zshrc calls this"
      ),
      Command.unlisted
    ),
  ])
);

const base = Shell.layer.pipe(Layer.provideMerge(Machine.layer));
const services = Layer.mergeAll(
  Setup.layer,
  Icons.layer,
  Changes.layer,
  Contents.layer
).pipe(
  Layer.provideMerge(Permission.layer),
  Layer.provideMerge(Layer.mergeAll(Inventory.layer, Network.layer)),
  Layer.provideMerge(
    Layer.mergeAll(Lists.layer, Sync.layer, Skills.layer, Casks.layer)
  ),
  Layer.provideMerge(base),
  Layer.provideMerge(NodeServices.layer)
);

const fail = (error: { readonly message: string }) =>
  Console.error(`dot: ${error.message}`).pipe(
    Effect.andThen(
      Effect.sync(() => {
        process.exitCode = 1;
      })
    )
  );

Command.run(dot, { version: "2.0.0" }).pipe(
  Effect.catchTag(["DotError", "NotAllowed", "Unreadable"], fail),
  Effect.provide(services),
  (program) => {
    NodeRuntime.runMain(program);
  }
);
