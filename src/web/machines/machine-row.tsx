import { Show } from "solid-js";

import type { Peer } from "../../shared/domain.ts";
import { ActionRow, RowIcon } from "../components/action-row.tsx";
import { TerminalCommand } from "../components/terminal-command.tsx";
import { MachineProfiles } from "./machine-profiles.tsx";
import { aboutPeer, expiresSoon, keyHint, peerStatus } from "./peers.ts";

export const MachineRow = (props: {
  readonly peer: Peer;
  readonly now: number;
}) => {
  const isSoon = () => expiresSoon(props.peer, props.now);
  return (
    <li>
      <ActionRow
        icon={
          <RowIcon name="machines" look={props.peer.online ? "on" : "plain"} />
        }
        title={props.peer.name}
        about={aboutPeer(props.peer)}
      >
        <span
          class={
            isSoon()
              ? "text-warning-foreground font-medium"
              : "text-muted-foreground"
          }
          title={keyHint(props.peer)}
        >
          {peerStatus(props.peer, props.now)}
        </span>
      </ActionRow>
      <Show when={props.peer.isSelf}>
        <div class="pb-2 pl-11.5">
          <MachineProfiles />
        </div>
      </Show>
      <Show when={isSoon()}>
        <div class="grid pb-2 pl-13.5">
          <Show
            when={props.peer.isSelf}
            fallback={
              <a
                class="justify-self-start underline underline-offset-4"
                href="https://login.tailscale.com/admin/machines"
                target="_blank"
                rel="noreferrer"
              >
                Turn off key expiry
              </a>
            }
          >
            <TerminalCommand text="hangar renew" />
          </Show>
        </div>
      </Show>
    </li>
  );
};
