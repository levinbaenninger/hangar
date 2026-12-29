import { Show } from "solid-js";

import { ActionRow, RowIcon } from "../components/action-row.tsx";
import { CopyButton } from "../components/terminal-command.tsx";
import { Button } from "../components/ui/button.tsx";
import { withoutScheme } from "../format.ts";
import type { Address } from "./addresses.ts";

export const AddressRow = (props: {
  readonly address: Address;
  readonly busy: boolean;
  readonly onStop: (port: number) => void;
}) => (
  <li>
    <ActionRow
      icon={<RowIcon name="link" />}
      title={
        <a
          href={props.address.url}
          target="_blank"
          rel="noreferrer"
          class="underline-offset-4 hover:underline"
        >
          {props.address.name}
        </a>
      }
      about={`${withoutScheme(props.address.url)}, ${props.address.why}`}
      hint={`${props.address.url}\n${props.address.why}`}
    >
      <Show when={props.address.isOff}>
        <span class="text-warning-foreground">Off</span>
      </Show>
      <CopyButton text={props.address.url} />
      <Show when={props.address.stops}>
        {(port) => (
          <Button
            size="sm"
            variant="ghost"
            class="text-muted-foreground"
            disabled={props.busy}
            onClick={() => {
              props.onStop(port());
            }}
            aria-label={`Stop sharing ${props.address.url}`}
          >
            Stop
          </Button>
        )}
      </Show>
    </ActionRow>
  </li>
);
