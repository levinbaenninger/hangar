import { useAtomSet } from "@effect/atom-solid";
import { Show } from "solid-js";

import { TerminalCommand } from "../components/terminal-command.tsx";
import { Button } from "../components/ui/button.tsx";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog.tsx";
import { HangarClient } from "../state/client.ts";

const openPermissionsAtom = HangarClient.mutation("OpenPermissions");

/** What to do when macOS keeps Homebrew from changing an app. */
export const Blocked = (props: {
  readonly app: string;
  readonly terminal: string | null;
  readonly onCancel: () => void;
  readonly onRetry: () => void;
}) => {
  const openPermissions = useAtomSet(() => openPermissionsAtom);
  const app = () => props.app || "the app you started Hangar from";
  return (
    <>
      <DialogHeader>
        <DialogTitle>macOS needs your permission</DialogTitle>
        <DialogDescription>
          Hangar was started from {app()}, and macOS doesn't let that change
          other apps. Nothing was touched.
        </DialogDescription>
      </DialogHeader>
      <p>
        Turn on {app()} under App Management, then try again. This also lets
        everything else you run from there change apps.
      </p>
      <Show when={props.terminal}>
        {(command) => (
          <div class="grid gap-2">
            <p>Or run it in another terminal that may do this already:</p>
            <TerminalCommand text={command()} />
          </div>
        )}
      </Show>
      <DialogFooter>
        <Button variant="ghost" onClick={props.onCancel}>
          Cancel
        </Button>
        <Button variant="outline" onClick={props.onRetry}>
          Try again
        </Button>
        <Button
          onClick={() => {
            openPermissions({ payload: undefined });
          }}
        >
          Open settings
        </Button>
      </DialogFooter>
    </>
  );
};
