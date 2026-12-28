import { useAtomValue } from "@effect/atom-solid";
import { Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { For, Show, createMemo, createSignal } from "solid-js";

import { daysUntil } from "../shared/domain.ts";
import type { LocalPort, Peer, Share } from "../shared/domain.ts";
import { Alert, AlertDescription, AlertTitle } from "./components/ui/alert.tsx";
import { Button } from "./components/ui/button.tsx";
import { Skeleton } from "./components/ui/skeleton.tsx";
import { Part } from "./page.tsx";
import { useSharing } from "./sharing.ts";
import { networkAtom } from "./state.ts";
import { Command, CopyButton, Help } from "./tips.tsx";

const date = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});
const ago = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

const osNames: Record<string, string> = {
  iOS: "iOS",
  linux: "Linux",
  macOS: "macOS",
  windows: "Windows",
};

const lastSeen = ({ lastSeen: at }: Peer, now: number) => {
  if (at === null) {
    return "Offline";
  }
  const hours = Math.round((at - now) / 3_600_000);
  return hours > -24
    ? ago.format(Math.min(hours, -1), "hour")
    : ago.format(Math.round(hours / 24), "day");
};

const MachineRow = (props: { readonly peer: Peer; readonly now: number }) => {
  const isSoon = () => daysUntil(props.peer.keyExpiry, props.now) <= 30;
  const status = () =>
    props.peer.online ? "Online" : lastSeen(props.peer, props.now);
  return (
    <li class="grid gap-2 py-2">
      <div class="flex flex-wrap items-center gap-x-2.5">
        <span
          aria-hidden="true"
          class={`size-2 shrink-0 rounded-full ${props.peer.online ? "bg-primary" : "bg-muted-foreground/40"}`}
        />
        <span class="font-medium wrap-anywhere">{props.peer.name}</span>
        <span class="text-muted-foreground">
          {osNames[props.peer.os] ?? props.peer.os}
          {props.peer.isSelf && ", this one"}
        </span>
        <span
          class={`ml-auto ${isSoon() ? "text-warning-foreground font-medium" : "text-muted-foreground"}`}
          title={
            props.peer.keyExpiry === null
              ? "The key never expires"
              : `The key expires ${date.format(props.peer.keyExpiry)}`
          }
        >
          {isSoon()
            ? `Key expires ${date.format(props.peer.keyExpiry ?? 0)}`
            : status()}
        </span>
      </div>
      <Show when={isSoon()}>
        <Show
          when={props.peer.isSelf}
          fallback={
            <a
              class="ml-4.5 justify-self-start underline underline-offset-4"
              href="https://login.tailscale.com/admin/machines"
              target="_blank"
              rel="noreferrer"
            >
              Turn off key expiry
            </a>
          }
        >
          <div class="pl-4.5">
            <Command text="dot renew" />
          </div>
        </Show>
      </Show>
    </li>
  );
};

/** An address other machines can open. */
const Address = (props: {
  readonly name: string;
  readonly url: string;
  readonly isActive?: boolean;
  readonly onStop?: (() => void) | undefined;
  readonly busy?: boolean;
}) => (
  <li class="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
    <span class="font-medium sm:w-44 sm:shrink-0">{props.name}</span>
    <a
      href={props.url}
      target="_blank"
      rel="noreferrer"
      class="text-muted-foreground hover:text-foreground min-w-0 flex-1 truncate underline-offset-4 hover:underline"
    >
      {props.url.replace(/^https?:\/\//u, "")}
    </a>
    <Show when={props.isActive === false}>
      <span class="text-warning-foreground">Off</span>
    </Show>
    <div class="flex items-center gap-1">
      <CopyButton text={props.url} />
      <Show when={props.onStop}>
        {(stop) => (
          <Button
            size="sm"
            variant="ghost"
            class="text-muted-foreground"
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
    </div>
  </li>
);

const LocalRow = (props: {
  readonly entry: LocalPort;
  readonly busy: boolean;
  readonly onShare: () => void;
}) => (
  <li class="flex min-h-11 items-center gap-3 py-1.5">
    <span class="font-medium wrap-anywhere">{props.entry.program}</span>
    <span class="text-muted-foreground tabular-nums">{props.entry.port}</span>
    <Button
      size="sm"
      variant="outline"
      class="ml-auto"
      disabled={props.busy}
      onClick={() => {
        props.onShare();
      }}
      aria-label={`Share port ${props.entry.port}, ${props.entry.program}`}
    >
      Share
    </Button>
  </li>
);

const shareName = (share: Share, self: string) =>
  share.machine === self
    ? share.program || `Port ${share.port}`
    : share.machine;

export const MachinesPage = () => {
  const result = useAtomValue(() => networkAtom);
  const network = createMemo(() =>
    Option.getOrUndefined(AsyncResult.value(result()))
  );
  const sharing = useSharing();
  const now = Date.now();
  const self = () => network()?.name ?? "";
  const shares = () => network()?.shares ?? [];
  const shared = createMemo(
    () =>
      new Set(
        shares()
          .filter((share) => share.machine === self())
          .map((share) => share.port)
      )
  );
  const ports = createMemo(() =>
    (network()?.ports ?? []).filter((entry) => !shared().has(entry.port))
  );
  /** High ports are picked at random, so nobody opens them by hand. */
  const reachable = () =>
    ports().filter(
      (entry) => entry.url !== null && (!entry.isApp || entry.port < 49_152)
    );
  const local = (isApp: boolean) =>
    ports().filter((entry) => entry.url === null && entry.isApp === isApp);
  const [showApps, setShowApps] = createSignal(false);
  const visibleLocal = () => [
    ...local(false),
    ...(showApps() ? local(true) : []),
  ];

  return (
    <div class="grid grid-cols-[minmax(0,1fr)] gap-8">
      <h1 class="sr-only">Machines</h1>
      <Show when={network()} fallback={<Skeleton class="h-64 w-full" />}>
        <Show when={network()?.error}>
          {(error) => (
            <Alert variant="destructive">
              <AlertTitle>{error()}</AlertTitle>
            </Alert>
          )}
        </Show>
        <For each={network()?.warnings ?? []}>
          {(warning) => (
            <Alert variant="destructive">
              <AlertTitle>Tailscale</AlertTitle>
              <AlertDescription>{warning}</AlertDescription>
            </Alert>
          )}
        </For>
        <Show when={network()?.error === null}>
          <Part title="Machines" count={network()?.machines.length}>
            <ul class="divide-y">
              <For each={network()?.machines ?? []} keyed={(peer) => peer.name}>
                {(peer) => <MachineRow peer={peer()} now={now} />}
              </For>
            </ul>
          </Part>
          <Part
            title="Shared"
            help={<Help>Every machine above can open these.</Help>}
          >
            <ul class="divide-y">
              <For each={shares()} keyed={(share) => share.url}>
                {(share) => (
                  <Address
                    name={shareName(share(), self())}
                    url={share().url}
                    isActive={share().active}
                    busy={sharing.busy()}
                    onStop={
                      share().onList && share().machine === self()
                        ? () => {
                            sharing.stop(share().port);
                          }
                        : undefined
                    }
                  />
                )}
              </For>
              <For each={reachable()} keyed={(entry) => entry.port}>
                {(entry) => (
                  <Address name={entry().program} url={entry().url ?? ""} />
                )}
              </For>
            </ul>
          </Part>
          <Part
            title="Only here"
            help={
              <Help>
                These listen on localhost. Share one to open it elsewhere.
              </Help>
            }
          >
            <ul class="divide-y">
              <For each={visibleLocal()} keyed={(entry) => entry.port}>
                {(entry) => (
                  <LocalRow
                    entry={entry()}
                    busy={sharing.busy()}
                    onShare={() => {
                      sharing.share(entry().port);
                    }}
                  />
                )}
              </For>
            </ul>
            <Show when={local(true).length > 0}>
              <Button
                size="sm"
                variant="ghost"
                class="text-muted-foreground -ml-2.5 justify-self-start"
                aria-expanded={showApps() ? "true" : "false"}
                onClick={() => {
                  setShowApps((isOpen) => !isOpen);
                }}
              >
                {showApps() ? "Hide apps" : `${local(true).length} apps`}
              </Button>
            </Show>
          </Part>
        </Show>
      </Show>
    </div>
  );
};
