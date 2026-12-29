import { useAtomValue } from "@effect/atom-solid";
import { For, Show, createMemo } from "solid-js";

import { Help } from "../components/help.tsx";
import { PageLayout } from "../components/page-layout.tsx";
import { Rows } from "../components/rows.tsx";
import { Section } from "../components/section.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "../components/ui/empty.tsx";
import { Kbd } from "../components/ui/kbd.tsx";
import { useFilter } from "../state/address.ts";
import { connectionAtom } from "../state/connection.ts";
import { networkAtom } from "../state/network.ts";
import { groupsAtom, missingAtom, overviewAtom } from "../state/overview.ts";
import { latest } from "../state/results.ts";
import { ConcernRow } from "./concern-row.tsx";
import { toConcerns } from "./concerns.ts";
import { GroupRow } from "./group-row.tsx";

const DecideHelp = () => (
  <Help>
    <p>
      <Kbd>K</Kbd> Keep: installed on a new machine too
    </p>
    <p>
      <Kbd>I</Kbd> Ignore: stays here, never asked again
    </p>
  </Help>
);

const needsYou = "Needs you";
const toDecide = "To decide";

export const TodayPage = () => {
  const connection = useAtomValue(() => connectionAtom);
  const missing = useAtomValue(() => missingAtom);
  const network = useAtomValue(() => networkAtom);
  const overview = useAtomValue(() => overviewAtom);
  const allConcerns = createMemo(() =>
    toConcerns({
      missing: missing(),
      network: latest(network()),
      now: Date.now(),
      overview: latest(overview()),
      syncProblems: connection()?.problems ?? [],
    })
  );
  const allGroups = useAtomValue(() => groupsAtom);
  const filter = useFilter();
  const concerns = createMemo(() =>
    allConcerns().filter(({ about = "", title }) =>
      filter.isShown(needsYou, title, about)
    )
  );
  const groups = createMemo(() =>
    allGroups().filter(({ about, items, title }) =>
      filter.isShown(toDecide, title, about, ...items.map(({ name }) => name))
    )
  );
  return (
    <PageLayout
      title="Today"
      chips={[
        { count: allConcerns().length, id: needsYou, label: needsYou },
        { count: allGroups().length, id: toDecide, label: toDecide },
      ]}
      isEmpty={concerns().length + groups().length === 0}
      empty={
        <Empty>
          <EmptyHeader>
            <EmptyTitle>All good</EmptyTitle>
            <EmptyDescription>Nothing to fix or decide.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      }
    >
      <Show when={concerns().length > 0}>
        <Section title={needsYou} count={concerns().length}>
          <Rows>
            <For each={concerns()} keyed={(concern) => concern.id}>
              {(concern) => <ConcernRow concern={concern()} />}
            </For>
          </Rows>
        </Section>
      </Show>
      <Show when={groups().length > 0}>
        <Section title={toDecide} count={groups().length} help={<DecideHelp />}>
          <Rows>
            <For each={groups()} keyed={(group) => group.id}>
              {(group) => <GroupRow group={group()} />}
            </For>
          </Rows>
        </Section>
      </Show>
    </PageLayout>
  );
};
