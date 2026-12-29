import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { open } from "../server/open.ts";
import { serve } from "../server/server.ts";
import { Shell } from "../system/shell.ts";
import { apply, move, remove, update } from "./change.ts";
import { add, assign, ignore, profile } from "./decide.ts";
import { list } from "./list.ts";
import { show, warn } from "./overview.ts";
import { renew, share, unshare } from "./share.ts";

const file = Argument.String("file").pipe(
  Argument.withDescription("A tracked file, like ~/.zshrc")
);
const mise = (...args: readonly string[]) =>
  Shell.use((shell) => shell.attached("mise", "dot", ...args)).pipe(
    Effect.asVoid
  );

/** The command with all it can do, in the order of its help. */
export const hangar = Command.make("hangar", {}, () => show).pipe(
  Command.withDescription(
    "Shows what is on this machine, and what should be. The lists are in ~/.config/mise: Brewfile, agents.toml and agents/mcp.toml. Only `hangar remove` uninstalls something."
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
      Command.withDescription("Run the server behind hangar open"),
      Command.unlisted
    ),
    list,
    add,
    assign,
    profile,
    ignore,
    remove,
    move,
    share,
    unshare,
    renew,
    apply,
    update,
    Command.make("history", { file }, (input) =>
      mise("history", "--path", input.file)
    ).pipe(Command.withDescription("Earlier versions of a file")),
    Command.make("undo", { file }, (input) =>
      mise("rollback", input.file)
    ).pipe(Command.withDescription("Put back the previous version of a file")),
    Command.make("warn", {}, () => warn).pipe(
      Command.withDescription(
        "Say what is about to go wrong; .zshrc calls this"
      ),
      Command.unlisted
    ),
  ])
);
