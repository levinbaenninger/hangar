import { useAtomSet, useAtomValue } from "@effect/atom-solid";
import type { JSX } from "@solidjs/web";
import { For, Match, Show, Switch } from "solid-js";

import type { Item, ItemState, TrackedFile } from "../shared/domain.ts";
import { singular } from "../shared/groups.ts";
import { Button } from "./components/ui/button.tsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "./components/ui/sheet.tsx";
import { canKeep, useDecide } from "./decide.ts";
import { EntryIcon } from "./entry-icon.tsx";
import {
  entryName,
  ifType,
  installAtom,
  openEntryAtom,
  openIdAtom,
  pageOf,
} from "./state.ts";
import type { Entry } from "./state.ts";
import { Command } from "./tips.tsx";

interface Fact {
  readonly label: string;
  readonly text: string;
  readonly link?: string;
}

const Facts = (props: { readonly facts: readonly Fact[] }) => (
  <dl class="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-4 gap-y-2.5">
    <For each={props.facts} keyed={(fact) => fact.label}>
      {(fact) => (
        <>
          <dt class="text-muted-foreground">{fact().label}</dt>
          <dd class="wrap-anywhere">
            <Show when={fact().link} fallback={fact().text}>
              {(link) => (
                <a
                  class="underline-offset-4 hover:underline"
                  href={link()}
                  target="_blank"
                  rel="noreferrer"
                >
                  {fact().text} <span aria-hidden="true">↗</span>
                </a>
              )}
            </Show>
          </dd>
        </>
      )}
    </For>
  </dl>
);

/** A command with its purpose above it, set apart from the facts. */
const Task = (props: {
  readonly title: string;
  readonly command: string;
  readonly note?: string | undefined;
}) => (
  <section class="grid gap-2">
    <h3 class="text-muted-foreground">{props.title}</h3>
    <Command text={props.command} />
    <Show when={props.note}>
      {(note) => <p class="text-muted-foreground">{note()}</p>}
    </Show>
  </section>
);

const Actions = (props: { readonly item: Item }) => {
  const decide = useDecide();
  const install = useAtomSet(() => installAtom);
  const whyNot = () =>
    typeof props.item.keep === "string" ? props.item.keep : undefined;
  return (
    <Switch>
      <Match when={props.item.state === "unlisted"}>
        <div class="grid gap-2.5">
          <div class="grid auto-cols-fr grid-flow-col gap-2">
            <Show when={canKeep(props.item)}>
              <Button
                onClick={() => {
                  decide(props.item.title, [props.item], "keep");
                }}
              >
                Keep
              </Button>
            </Show>
            <Button
              variant="outline"
              onClick={() => {
                decide(props.item.title, [props.item], "ignore");
              }}
            >
              Ignore
            </Button>
          </div>
          <Show when={whyNot()}>
            {(reason) => <p class="text-muted-foreground">{reason()}</p>}
          </Show>
        </div>
      </Match>
      <Match when={props.item.state === "missing"}>
        <Button
          onClick={() => {
            install();
          }}
        >
          Install
        </Button>
      </Match>
    </Switch>
  );
};

const states: Record<Exclude<ItemState, "unlisted">, string> = {
  ignored: "Ignored",
  listed: "On your list",
  missing: "Missing here",
};

const host = (url: string) =>
  url.replace(/^https?:\/\/(?:www\.)?/u, "").replace(/\/.*$/u, "");

/** What the note of an item is about. Apps and tools have none. */
const noteLabel = ({ kind, state }: Item) => {
  if (state === "ignored") {
    return "Reason";
  }
  if (kind === "mcp") {
    return "Runs";
  }
  return kind === "npm" && state === "unlisted" ? "Version" : "Source";
};

const itemFacts = (item: Item): readonly Fact[] => [
  // The buttons say that it is undecided.
  ...(item.state === "unlisted"
    ? []
    : [{ label: "Status", text: states[item.state] }]),
  ...(typeof item.keep !== "string" &&
  (item.state === "listed" || item.state === "missing")
    ? [{ label: "List", text: item.keep.file }]
    : []),
  ...(item.name.toLowerCase() === item.title.toLowerCase()
    ? []
    : [{ label: "Package", text: item.name }]),
  ...(item.note === "" ? [] : [{ label: noteLabel(item), text: item.note }]),
  ...(item.homepage === null
    ? []
    : [{ label: "Website", link: item.homepage, text: host(item.homepage) }]),
];

const uninstallNote = ({ keep, state }: Item) =>
  state === "listed" && typeof keep !== "string"
    ? `Then delete its line in ${keep.file}.`
    : undefined;

const Rule = () => <hr class="border-border" />;

const ItemDetail = (props: { readonly item: Item }) => (
  <>
    <Show when={props.item.about}>
      {(about) => <p class="leading-relaxed">{about()}</p>}
    </Show>
    <Actions item={props.item} />
    <Show when={itemFacts(props.item).length > 0}>
      <Rule />
      <Facts facts={itemFacts(props.item)} />
    </Show>
    <Show when={props.item.uninstall}>
      {(command) => (
        <>
          <Rule />
          <Task
            title="Uninstall"
            command={command()}
            note={uninstallNote(props.item)}
          />
        </>
      )}
    </Show>
  </>
);

const when = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
});

const FileDetail = (props: { readonly file: TrackedFile }) => (
  <>
    <p>Synced to your private repo, so keep passwords out.</p>
    <Rule />
    <Task title="Earlier versions" command={`dot history ${props.file.path}`} />
    <Task
      title="Undo the last change"
      command={`dot undo ${props.file.path}`}
    />
  </>
);

const fileKinds: Record<TrackedFile["type"], string> = {
  absent: "Tracked, but not on this machine",
  file: "Tracked file",
  folder: "Tracked folder",
};

const subtitle = (entry: Entry): JSX.Element => {
  if (entry.type === "item") {
    return singular[entry.item.kind];
  }
  if (entry.type === "other") {
    return "App";
  }
  const { changedAt, type } = entry.file;
  return changedAt === null
    ? fileKinds[type]
    : `Changed ${when.format(changedAt)}`;
};

/** Explains one entry in a panel beside the page. */
export const EntryDetail = () => {
  const selected = useAtomValue(() => openEntryAtom);
  const open = useAtomSet(() => openIdAtom);
  return (
    <Sheet
      open={selected() !== undefined}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          open(undefined);
        }
      }}
    >
      <SheetContent
        initialFocus="content"
        class="w-full gap-0 overflow-y-auto outline-none sm:max-w-sm"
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
                <Switch>
                  <Match when={ifType(entry(), "item")}>
                    {(found) => <ItemDetail item={found().item} />}
                  </Match>
                  <Match when={ifType(entry(), "file")}>
                    {(found) => <FileDetail file={found().file} />}
                  </Match>
                  <Match when={entry().type === "other"}>
                    <Facts
                      facts={[
                        { label: "Source", text: "App Store or a download" },
                        {
                          label: "List",
                          text: "None, Homebrew can't install it",
                        },
                      ]}
                    />
                  </Match>
                </Switch>
              </div>
            </>
          )}
        </Show>
      </SheetContent>
    </Sheet>
  );
};
