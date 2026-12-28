import { useAtomSet, useAtomValue } from "@effect/atom-solid";
import { Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { For, Show, createMemo, createSignal } from "solid-js";

import { daysUntil } from "../shared/domain.ts";
import type { LocalPort, Peer, Share } from "../shared/domain.ts";
import { Copyable } from "./command.tsx";
import { Alert, AlertDescription, AlertTitle } from "./components/ui/alert.tsx";
import { Button } from "./components/ui/button.tsx";
import { toast } from "./components/ui/toast.tsx";
import { why } from "./decide.ts";
import { PageShell, Part } from "./page.tsx";
import {
  networkAtom,
  networkKeys,
  shareAtom,
  stopSharingAtom,
} from "./state.ts";

const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });

const osNames: Record<string, string> = {
  iOS: "iPhone or iPad",
  linux: "Linux",
  macOS: "Mac",
  windows: "Windows",
};

const status = (peer: Peer) => {
  if (peer.online) {
    return "Online";
  }
  return peer.lastSeen === null
    ? "Offline"
    : `Offline since ${date.format(peer.lastSeen)}`;
};

const MachineRow = (props: { readonly peer: Peer; readonly now: number }) => {
  const isSoon = () => daysUntil(props.peer.keyExpiry, props.now) <= 30;
  return (
    <li class="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 py-2 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
      <span
        aria-hidden="true"
        class={`size-2 rounded-full ${props.peer.online ? "bg-primary" : "bg-muted-foreground/40"}`}
      />
      <div>
        <p class="font-medium wrap-anywhere">
          {props.peer.name}
          <Show when={props.peer.isSelf}>
            <span class="text-muted-foreground font-normal"> (this one)</span>
          </Show>
        </p>
        <p class="text-muted-foreground">
          {osNames[props.peer.os] ?? props.peer.os}. {status(props.peer)}
        </p>
      </div>
      <p
        class={`max-sm:col-start-2 ${isSoon() ? "text-warning-foreground font-medium" : "text-muted-foreground"}`}
      >
        {props.peer.keyExpiry === null
          ? "Key never expires"
          : `Key expires ${date.format(props.peer.keyExpiry)}`}
      </p>
    </li>
  );
};

const useSharing = () => {
  const share = useAtomSet(() => shareAtom, { mode: "promise" });
  const stop = useAtomSet(() => stopSharingAtom, { mode: "promise" });
  const [busy, setBusy] = createSignal(false);
  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    try {
      toast.success(await work());
    } catch (error) {
      toast.error("That did not work", { description: why(error) });
    }
    setBusy(false);
  };
  const reload = { reactivityKeys: networkKeys };
  return {
    busy,
    share: async (port: number) => {
      await run(async () => {
        const url = await share({ payload: { port }, ...reload });
        return `Shared as ${url}`;
      });
    },
    stop: async (port: number) => {
      await run(async () => {
        await stop({ payload: { port }, ...reload });
        return `Port ${port} is no longer shared`;
      });
    },
  };
};

/** An address other machines can open. */
const Address = (props: {
  readonly name: string;
  readonly url: string;
  readonly note?: string | undefined;
  readonly onStop?: (() => void) | undefined;
  readonly busy?: boolean;
}) => (
  <li class="grid grid-cols-[minmax(0,1fr)] items-center gap-x-4 gap-y-1.5 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,26rem)_3.5rem]">
    <p class="font-medium wrap-anywhere">
      {props.name}
      <Show when={props.note}>
        {(note) => (
          <span class="text-muted-foreground block font-normal">{note()}</span>
        )}
      </Show>
    </p>
    <Copyable text={props.url} />
    <Show when={props.onStop}>
      {(stop) => (
        <Button
          variant="outline"
          class="justify-self-start"
          disabled={props.busy ?? false}
          onClick={() => {
            stop()();
          }}
          aria-label={`Stop sharing ${props.url}`}
        >
          Stop
        </Button>
      )}
    </Show>
  </li>
);

const shareNote = (share: Share, self: string) => {
  if (!share.active) {
    return "On the list, not shared right now";
  }
  return share.machine === self ? "Shared" : `On ${share.machine}`;
};

const LocalRow = (props: {
  readonly entry: LocalPort;
  readonly busy: boolean;
  readonly onShare: () => void;
}) => (
  <li class="flex items-center gap-4 py-1.5">
    <p class="min-w-0 flex-1 wrap-anywhere">
      <span class="font-medium">{props.entry.program}</span>{" "}
      <span class="text-muted-foreground tabular-nums">
        port {props.entry.port}
      </span>
    </p>
    <Button
      variant="outline"
      disabled={props.busy}
      onClick={props.onShare}
      aria-label={`Share port ${props.entry.port}, ${props.entry.program}`}
    >
      Share
    </Button>
  </li>
);

const KeyHelp = (props: { readonly peers: readonly Peer[] }) => (
  <Alert>
    <AlertTitle>
      {props.peers.map((peer) => peer.name).join(", ")}{" "}
      {props.peers.length === 1 ? "drops" : "drop"} off Tailscale soon
    </AlertTitle>
    <AlertDescription class="grid gap-3">
      <p>
        Sign in again on that machine. This cuts its connection for a moment:
      </p>
      <Copyable text="tailscale up --force-reauth" />
      <p>
        For servers, turn off key expiry in the{" "}
        <a
          href="https://login.tailscale.com/admin/machines"
          target="_blank"
          rel="noreferrer"
          class="text-foreground underline underline-offset-4"
        >
          Tailscale admin console
        </a>{" "}
        instead.
      </p>
    </AlertDescription>
  </Alert>
);

const headline = (online: number, all: number) =>
  `${online} of ${all} machines ${online === 1 ? "is" : "are"} online`;

export const MachinesPage = () => {
  const result = useAtomValue(() => networkAtom);
  const network = createMemo(() =>
    Option.getOrUndefined(AsyncResult.value(result()))
  );
  const sharing = useSharing();
  const now = Date.now();
  const machines = () => network()?.machines ?? [];
  const soon = createMemo(() =>
    machines().filter((peer) => daysUntil(peer.keyExpiry, now) <= 30)
  );
  const shares = () => network()?.shares ?? [];
  const shared = createMemo(
    () =>
      new Set(
        shares()
          .filter((share) => share.machine === network()?.name)
          .map((share) => share.port)
      )
  );
  const ports = () => network()?.ports ?? [];
  const open = createMemo(() =>
    ports().filter((entry) => entry.url !== null && !shared().has(entry.port))
  );
  const local = createMemo(() =>
    ports().filter((entry) => entry.url === null && !shared().has(entry.port))
  );
  const [showApps, setShowApps] = createSignal(false);
  const programs = () => local().filter((entry) => !entry.isApp);
  const apps = () => local().filter((entry) => entry.isApp);
  /** High ports are picked at random, so nobody opens them by hand. */
  const reachable = () =>
    open().filter((entry) => !entry.isApp || entry.port < 49_152);

  return (
    <PageShell
      title={
        network()?.error ??
        (network()
          ? headline(
              machines().filter((peer) => peer.online).length,
              machines().length
            )
          : "Asking Tailscale")
      }
    >
      <Show when={network()?.error === null}>
        <Show when={soon().length > 0}>
          <KeyHelp peers={soon()} />
        </Show>
        <For each={network()?.warnings ?? []}>
          {(warning) => (
            <Alert variant="destructive">
              <AlertTitle>Tailscale reports a problem here</AlertTitle>
              <AlertDescription>{warning}</AlertDescription>
            </Alert>
          )}
        </For>
        <Part title="Machines">
          <ul class="divide-y">
            <For each={machines()} keyed={(peer) => peer.name}>
              {(peer) => <MachineRow peer={peer()} now={now} />}
            </For>
          </ul>
        </Part>
        <Part
          title="Open from your other machines"
          about="These addresses work on every machine above, and nowhere else."
        >
          <ul class="divide-y">
            <For each={shares()} keyed={(share) => share.url}>
              {(share) => (
                <Address
                  name={share().program || `Port ${share().port}`}
                  note={shareNote(share(), network()?.name ?? "")}
                  url={share().url}
                  busy={sharing.busy()}
                  onStop={
                    share().onList && share().machine === network()?.name
                      ? () => {
                          void sharing.stop(share().port);
                        }
                      : undefined
                  }
                />
              )}
            </For>
            <For each={reachable()} keyed={(entry) => entry.port}>
              {(entry) => (
                <Address
                  name={entry().program}
                  note="Reachable on its own"
                  url={entry().url ?? ""}
                />
              )}
            </For>
          </ul>
        </Part>
        <Part
          title="Only on this machine"
          about="These listen on localhost, so your other machines get no answer until you share them."
        >
          <Show
            when={programs().length > 0}
            fallback={
              <p class="text-muted-foreground py-1.5">
                No dev server is running right now. Start one and check again.
              </p>
            }
          >
            <ul class="divide-y">
              <For each={programs()} keyed={(entry) => entry.port}>
                {(entry) => (
                  <LocalRow
                    entry={entry()}
                    busy={sharing.busy()}
                    onShare={() => {
                      void sharing.share(entry().port);
                    }}
                  />
                )}
              </For>
            </ul>
          </Show>
          <Show when={apps().length > 0}>
            <Button
              variant="ghost"
              class="-ml-2.5 justify-self-start"
              aria-expanded={showApps() ? "true" : "false"}
              onClick={() => {
                setShowApps((isOpen) => !isOpen);
              }}
            >
              {showApps() ? "Hide" : "Show"} {apps().length} ports of apps
            </Button>
          </Show>
          <Show when={showApps()}>
            <ul class="divide-y">
              <For each={apps()} keyed={(entry) => entry.port}>
                {(entry) => (
                  <LocalRow
                    entry={entry()}
                    busy={sharing.busy()}
                    onShare={() => {
                      void sharing.share(entry().port);
                    }}
                  />
                )}
              </For>
            </ul>
          </Show>
        </Part>
      </Show>
    </PageShell>
  );
};
