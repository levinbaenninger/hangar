import { For, Show, createMemo } from "solid-js";

import { Help } from "../components/help.tsx";
import { PageLayout } from "../components/page-layout.tsx";
import { Rows } from "../components/rows.tsx";
import { Section } from "../components/section.tsx";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../components/ui/alert.tsx";
import { useFilter } from "../state/address.ts";
import { useSharing, networkAtom } from "../state/network.ts";
import { useSettled } from "../state/results.ts";
import { AddressRow } from "./address-row.tsx";
import { toAddresses, localPorts } from "./addresses.ts";
import { MachineRow } from "./machine-row.tsx";
import { PortRow } from "./port-row.tsx";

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
  const addresses = createMemo(() => toAddresses(network()));
  const local = createMemo(() => [
    { ports: localPorts(network(), false), title: localTitle },
    { ports: localPorts(network(), true), title: appsTitle },
  ]);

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
    local().map(({ ports, title }) => ({
      rows: ports.filter(({ port, program }) =>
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
          count: local().reduce((sum, { ports }) => sum + ports.length, 0),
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
                    <PortRow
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
