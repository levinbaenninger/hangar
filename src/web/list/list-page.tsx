import { useAtomValue } from "@effect/atom-solid";
import { For, Show, createMemo } from "solid-js";

import { toBlocks } from "../../shared/browse.ts";
import type { Block } from "../../shared/browse.ts";
import { IconButton } from "../components/icon-button.tsx";
import { PageLayout } from "../components/page-layout.tsx";
import { Rows } from "../components/rows.tsx";
import { Section } from "../components/section.tsx";
import { Button } from "../components/ui/button.tsx";
import { useFilter } from "../state/address.ts";
import { pageEntriesAtom } from "../state/overview.ts";
import { pageTitles } from "../state/pages.ts";
import type { Page } from "../state/pages.ts";
import { movePlan, removePlan } from "../tasks/plans.ts";
import { useStart } from "../tasks/start.ts";
import { appChips, chipOf, chipOrder, toChips } from "./chips.ts";
import { EntryRow } from "./entry-row.tsx";
import { startsClosed, toRow } from "./rows.ts";
import type { ListRow } from "./rows.ts";

/** What can be done with a whole group at once. */
const BlockAction = (props: { readonly block: Block<ListRow> }) => {
  const start = useStart();
  const removable = () =>
    props.block.rows.flatMap(({ entry }) =>
      entry.type === "item" &&
      entry.item.kind === "skill" &&
      entry.item.remove !== null
        ? [entry.item]
        : []
    );
  const isRepo = () => props.block.title.includes("/");
  return (
    <>
      <Show when={props.block.title === appChips.movable}>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            start(
              movePlan(
                props.block.rows.flatMap(({ entry }) =>
                  entry.type === "other" ? [entry.app] : []
                )
              )
            );
          }}
        >
          Move all
        </Button>
      </Show>
      <Show when={isRepo() && removable().length > 0}>
        <IconButton
          icon="trash"
          label={`Uninstall all from ${props.block.title}`}
          onClick={() => {
            start(removePlan(removable(), props.block.title));
          }}
        />
      </Show>
    </>
  );
};

const EntryRows = (props: { readonly rows: readonly ListRow[] }) => (
  <Rows>
    <For each={props.rows} keyed={(row) => row.entry.id}>
      {(row) => <EntryRow entry={row().entry} />}
    </For>
  </Rows>
);

export const ListPage = (props: { readonly page: Page }) => {
  const entries = useAtomValue(() => pageEntriesAtom(props.page));
  const filter = useFilter();
  const blocks = createMemo(() =>
    // Groups come from the whole list, so filtering doesn't move things around.
    toBlocks(
      entries().map(toRow),
      chipOrder,
      // Skills are grouped by repo, and one skill makes no group.
      () => props.page !== "skill"
    )
      .map((block) => ({
        ...block,
        rows: block.rows.filter(({ entry, origin, title, words }) =>
          filter.isShown(chipOf(entry), title, origin, words)
        ),
      }))
      .filter(({ rows }) => rows.length > 0)
  );
  return (
    <PageLayout
      title={pageTitles[props.page]}
      chips={toChips(entries())}
      isEmpty={blocks().length === 0}
    >
      <For each={blocks()} keyed={({ title }) => title}>
        {(block) => (
          <Show
            when={block().title !== ""}
            fallback={<EntryRows rows={block().rows} />}
          >
            <Section
              title={block().title}
              count={block().rows.length}
              startsClosed={startsClosed(block())}
              actions={<BlockAction block={block()} />}
            >
              <EntryRows rows={block().rows} />
            </Section>
          </Show>
        )}
      </For>
    </PageLayout>
  );
};
