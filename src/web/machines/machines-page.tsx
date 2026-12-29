import { For, Show, createMemo } from "solid-js";

import { daysUntil } from "../../shared/domain.ts";
import type { LocalPort, Peer, Share } from "../../shared/domain.ts";
import { ActionRow, RowIcon } from "../components/action-row.tsx";
import { Help } from "../components/help.tsx";
import { PageLayout } from "../components/page-layout.tsx";
import { Rows } from "../components/rows.tsx";
import { Section } from "../components/section.tsx";
import {
  TerminalCommand,
  CopyButton,
} from "../components/terminal-command.tsx";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../components/ui/alert.tsx";
import { Button } from "../components/ui/button.tsx";
import { useFilter } from "../state/address.ts";
import { useSharing, networkAtom } from "../state/network.ts";
import { useSettled } from "../state/results.ts";
import { MachineProfiles } from "./profiles.tsx";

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
  const about = () => {
    const os = osNames[props.peer.os] ?? props.peer.os;
    if (props.peer.isSelf) {
      return `${os}, this one`;
    }
    // The Rex app signs in to Tailscale as a device of its own.
    return props.peer.name.endsWith("-rex") ? `${os}, only for Rex` : os;
  };
  return (
    <li>
      <ActionRow
        icon={
          <RowIcon name="machines" look={props.peer.online ? "on" : "plain"} />
        }
        title={props.peer.name}
        about={about()}
      >
        <span
          class={
            isSoon()
              ? "text-warning-foreground font-medium"
              : "text-muted-foreground"
          }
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
            <TerminalCommand text="dot renew" />
          </Show>
        </div>
      </Show>
    </li>
  );
};

/** An address other machines can open, and who made it one. */
interface Address {
  readonly name: string;
  readonly url: string;
  readonly why: string;
  readonly isOff: boolean;
  /** The port, when Hangar shares it and can stop that. */
  readonly stops: number | null;
}

const shareAddress = (share: Share, self: string): Address => {
  const isHere = share.machine === self;
  const program = share.program || `Port ${share.port}`;
  const madeBy = "set up in Tailscale, not by Hangar";
  return {
    isOff: !share.active,
    name: isHere ? program : share.machine,
    stops: share.onList && isHere ? share.port : null,
    url: share.url,
    why: share.onList ? "on your list" : madeBy,
  };
};

const openAddress = (entry: LocalPort): Address => ({
  isOff: false,
  name: entry.program,
  stops: null,
  url: entry.url ?? "",
  why: entry.isOnLan
    ? "opened by the program itself, on your local network too"
    : "opened by the program itself",
});

const shortUrl = (url: string) => url.replace(/^https?:\/\//u, "");

const AddressRow = (props: {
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
      about={`${shortUrl(props.address.url)}, ${props.address.why}`}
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

const LocalRow = (props: {
  readonly entry: LocalPort;
  readonly busy: boolean;
  readonly onShare: () => void;
}) => (
  <li>
    <ActionRow
      icon={<RowIcon name="tool" />}
      title={props.entry.program}
      about={`Port ${props.entry.port}`}
    >
      <Button
        size="sm"
        variant="outline"
        disabled={props.busy}
        onClick={() => {
          props.onShare();
        }}
        aria-label={`Share port ${props.entry.port}, ${props.entry.program}`}
      >
        Share
      </Button>
    </ActionRow>
  </li>
);

const Problems = (props: {
  readonly error: string | null;
  readonly warnings: readonly string[];
}) => (
  <>
    <Show when={props.error}>
      {(error) => (
        <Alert variant="destructive">
          <AlertTitle>{error()}</AlertTitle>
        </Alert>
      )}
    </Show>
    <For each={props.warnings}>
      {(warning) => (
        <Alert variant="destructive">
          <AlertTitle>Tailscale</AlertTitle>
          <AlertDescription>{warning}</AlertDescription>
        </Alert>
      )}
    </For>
  </>
);

const machinesTitle = "Machines";
const sharedTitle = "Shared";
const localTitle = "Only here";
const appsTitle = "Only here, from apps";

export const MachinesPage = () => {
  const network = useSettled(() => networkAtom);
  const sharing = useSharing();
  const filter = useFilter();
  const now = Date.now();
  const ports = createMemo(() => {
    const { name, ports: all, shares } = network();
    const shared = new Set(
      shares.filter(({ machine }) => machine === name).map(({ port }) => port)
    );
    return all.filter(({ port }) => !shared.has(port));
  });
  const addresses = createMemo(() => [
    ...network().shares.map((share) => shareAddress(share, network().name)),
    ...ports()
      // High ports are picked at random, so nobody opens them by hand.
      .filter(
        ({ isApp, port, url }) => url !== null && (!isApp || port < 49_152)
      )
      .map(openAddress),
  ]);
  const local = (isApp: boolean) =>
    ports().filter((entry) => entry.url === null && entry.isApp === isApp);

  const shownMachines = createMemo(() =>
    network().machines.filter(({ name, os }) =>
      filter.isShown(machinesTitle, name, os)
    )
  );
  const shownAddresses = createMemo(() =>
    addresses().filter(({ name, url, why }) =>
      filter.isShown(sharedTitle, name, url, why)
    )
  );
  const shownLocal = createMemo(() =>
    [localTitle, appsTitle].map((title) => ({
      rows: local(title === appsTitle).filter(({ port, program }) =>
        filter.isShown(localTitle, program, String(port))
      ),
      title,
    }))
  );
  const count = () =>
    shownMachines().length +
    shownAddresses().length +
    shownLocal().reduce((sum, { rows }) => sum + rows.length, 0);

  return (
    <PageLayout
      title={machinesTitle}
      chips={[
        {
          count: network().machines.length,
          id: machinesTitle,
          label: machinesTitle,
        },
        { count: addresses().length, id: sharedTitle, label: sharedTitle },
        {
          count: local(false).length + local(true).length,
          id: localTitle,
          label: localTitle,
        },
      ]}
      isEmpty={count() === 0 && network().error === null}
    >
      <Problems error={network().error} warnings={network().warnings} />
      <Show when={shownMachines().length > 0}>
        <Section title={machinesTitle} count={shownMachines().length}>
          <Rows>
            <For each={shownMachines()} keyed={(peer) => peer.name}>
              {(peer) => <MachineRow peer={peer()} now={now} />}
            </For>
          </Rows>
        </Section>
      </Show>
      <Show when={shownAddresses().length > 0}>
        <Section
          title={sharedTitle}
          count={shownAddresses().length}
          help={
            <Help>
              Your machines on Tailscale can open these. Nobody else can, unless
              it says local network.
            </Help>
          }
        >
          <Rows>
            <For each={shownAddresses()} keyed={({ url }) => url}>
              {(address) => (
                <AddressRow
                  address={address()}
                  busy={sharing.isBusy()}
                  onStop={sharing.stop}
                />
              )}
            </For>
          </Rows>
        </Section>
      </Show>
      <For each={shownLocal()} keyed={({ title }) => title}>
        {(part) => (
          <Show when={part().rows.length > 0}>
            <Section
              title={part().title}
              count={part().rows.length}
              startsClosed={part().title === appsTitle}
              help={
                <Help>
                  These listen on localhost. Share one to open it elsewhere.
                </Help>
              }
            >
              <Rows>
                <For each={part().rows} keyed={(entry) => entry.port}>
                  {(entry) => (
                    <LocalRow
                      entry={entry()}
                      busy={sharing.isBusy()}
                      onShare={() => {
                        sharing.share(entry().port);
                      }}
                    />
                  )}
                </For>
              </Rows>
            </Section>
          </Show>
        )}
      </For>
    </PageLayout>
  );
};
