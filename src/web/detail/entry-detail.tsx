import { useAtomValue } from "@effect/atom-solid";
import { Match, Show, Switch, createMemo } from "solid-js";

import { EntryIcon } from "../components/entry-icon.tsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "../components/ui/sheet.tsx";
import { usePanel } from "../state/address.ts";
import { entryName, pageOf } from "../state/entries.ts";
import type { Entry } from "../state/entries.ts";
import { entriesAtom } from "../state/overview.ts";
import { AppDetail } from "./app-detail.tsx";
import { hasContents, subtitle } from "./facts.ts";
import { FileDetail } from "./file-detail.tsx";
import { ItemDetail } from "./item-detail.tsx";

const Detail = (props: { readonly entry: Entry }) => (
  <Switch>
    <Match when={props.entry.type === "item" && props.entry}>
      {(found) => <ItemDetail item={found().item} />}
    </Match>
    <Match when={props.entry.type === "file" && props.entry}>
      {(found) => <FileDetail file={found().file} />}
    </Match>
    <Match when={props.entry.type === "other" && props.entry}>
      {(found) => <AppDetail app={found().app} />}
    </Match>
  </Switch>
);

/** Explains one entry in a panel beside the page. */
export const EntryDetail = () => {
  const entries = useAtomValue(() => entriesAtom);
  const panel = usePanel();
  const selected = createMemo(() =>
    entries().find((entry) => entry.id === panel.openId())
  );
  return (
    <Sheet
      open={selected() !== undefined}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          panel.close();
        }
      }}
    >
      <SheetContent
        initialFocus="content"
        class={[
          "gap-0 overflow-y-auto outline-none data-[side=right]:w-full",
          hasContents(selected())
            ? "data-[side=right]:sm:max-w-2xl"
            : "data-[side=right]:sm:max-w-sm",
        ].join(" ")}
      >
        <Show when={selected()}>
          {(entry) => (
            <>
              <SheetHeader class="flex-row items-center gap-3 border-b px-5 py-4 pr-14">
                <EntryIcon id={entry().id} page={pageOf(entry())} isLarge />
                <div class="grid min-w-0 gap-0.5">
                  <SheetTitle class="leading-tight font-semibold wrap-anywhere">
                    {entryName(entry())}
                  </SheetTitle>
                  <SheetDescription class="leading-tight">
                    {subtitle(entry())}
                  </SheetDescription>
                </div>
              </SheetHeader>
              <div class="grid grid-cols-[minmax(0,1fr)] gap-5 p-5">
                <Detail entry={entry()} />
              </div>
            </>
          )}
        </Show>
      </SheetContent>
    </Sheet>
  );
};
