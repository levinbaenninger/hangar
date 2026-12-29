import { useAtomValue } from "@effect/atom-solid";
import type { JSX } from "@solidjs/web";
import { For, Match, Show, Switch, createMemo } from "solid-js";

import type {
  Item,
  ItemState,
  OtherApp,
  TrackedFile,
} from "../../shared/domain.ts";
import { canHaveProfile, isForOthers } from "../../shared/domain.ts";
import { singular } from "../../shared/groups.ts";
import { EntryIcon } from "../components/entry-icon.tsx";
import { TerminalCommand } from "../components/terminal-command.tsx";
import { Button } from "../components/ui/button.tsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "../components/ui/sheet.tsx";
import { ItemProfile } from "../machines/profiles.tsx";
import { usePanel } from "../state/address.ts";
import { canKeep } from "../state/choices.ts";
import { useDecide } from "../state/decide.ts";
import { entryName, ifType, pageOf } from "../state/entries.ts";
import type { Entry } from "../state/entries.ts";
import { entriesAtom } from "../state/overview.ts";
import {
  installPlan,
  moveCommand,
  movePlan,
  removePlan,
} from "../tasks/plans.ts";
import { useStart } from "../tasks/start.ts";
import { ContentsPart } from "./contents.tsx";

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
    <TerminalCommand text={props.command} />
    <Show when={props.note}>
      {(note) => <p class="text-muted-foreground">{note()}</p>}
    </Show>
  </section>
);

const Actions = (props: { readonly item: Item }) => {
  const decide = useDecide();
  const start = useStart();
  const whyNot = () =>
    typeof props.item.keep === "string" ? props.item.keep : undefined;
  return (
    <Switch>
      <Match when={props.item.state === "unlisted"}>
        <div class="grid gap-2.5">
          <div class="grid max-w-85 auto-cols-fr grid-flow-col gap-2">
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
            start(installPlan);
          }}
        >
          Install
        </Button>
      </Match>
    </Switch>
  );
};

const states: Record<Exclude<ItemState, "unlisted">, string> = {
  away: "Not for this machine",
  elsewhere: "Not for this machine",
  ignored: "Ignored",
  included: "Needs no list",
  listed: "On your list",
  missing: "Missing here",
};

const host = (url: string) =>
  url.replace(/^https?:\/\/(?:www\.)?/u, "").replace(/\/.*$/u, "");

/** What the note of an item is about. Apps and tools have none. */
const noteLabel = ({ kind, state }: Item) => {
  if (state === "ignored" || state === "included") {
    return "Reason";
  }
  if (kind === "mcp") {
    return "Runs";
  }
  return kind === "npm" && state === "unlisted" ? "Version" : "Source";
};

const isOnList = ({ state }: Item) =>
  state === "listed" || state === "missing" || isForOthers(state);

const itemFacts = (item: Item): readonly Fact[] => [
  // The buttons say that it is undecided.
  ...(item.state === "unlisted"
    ? []
    : [{ label: "Status", text: states[item.state] }]),
  ...(item.only === "" ? [] : [{ label: "Machines", text: item.only }]),
  ...(typeof item.keep !== "string" && isOnList(item)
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

const Rule = () => <hr class="border-border" />;

const RemoveButton = (props: { readonly item: Item }) => {
  const start = useStart();
  return (
    <Show when={props.item.remove}>
      {(kind) => (
        <Button
          variant={kind() === "uninstall" ? "destructive" : "outline"}
          size="sm"
          class="justify-self-start"
          onClick={() => {
            start(removePlan([props.item]));
          }}
        >
          {kind() === "uninstall" ? "Uninstall" : "Take off the list"}
        </Button>
      )}
    </Show>
  );
};

/** Skills and plugins that are here can be looked into, MCP servers always. */
const readable = ({ kind, name, state }: Item) =>
  kind === "mcp" ||
  ((kind === "skill" || kind === "plugin") &&
    state !== "missing" &&
    state !== "away")
    ? { name, type: kind }
    : undefined;

const ItemDetail = (props: { readonly item: Item }) => (
  <>
    <Show when={props.item.about}>
      {(about) => <p class="leading-relaxed">{about()}</p>}
    </Show>
    <Actions item={props.item} />
    <Show when={itemFacts(props.item).length > 0}>
      <Show
        when={
          props.item.about !== "" ||
          props.item.state === "unlisted" ||
          props.item.state === "missing"
        }
      >
        <Rule />
      </Show>
      <Facts facts={itemFacts(props.item)} />
    </Show>
    <Show
      when={
        canHaveProfile(props.item.kind) &&
        isOnList(props.item) &&
        // Its condition is another one, which only the Brewfile can change.
        (props.item.profile !== null || !isForOthers(props.item.state))
      }
    >
      <ItemProfile item={props.item} />
    </Show>
    <RemoveButton item={props.item} />
    <Show when={readable(props.item)}>
      {(target) => (
        <>
          <Rule />
          <ContentsPart target={target()} />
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
    <Show when={props.file.type !== "absent"}>
      <Rule />
      <ContentsPart target={{ name: props.file.path, type: "file" }} />
    </Show>
  </>
);

const OtherDetail = (props: { readonly app: OtherApp }) => {
  const start = useStart();
  const cask = () => props.app.cask;
  const facts = (): readonly Fact[] => {
    const found = cask();
    return [
      {
        label: "Source",
        text: props.app.isFromStore ? "App Store" : "Downloaded",
      },
      ...(found
        ? [
            { label: "Homebrew", text: found.name },
            {
              label: "Website",
              link: found.homepage,
              text: host(found.homepage),
            },
          ]
        : [{ label: "Homebrew", text: "Not found" }]),
    ];
  };
  return (
    <>
      <Show when={cask()?.about}>{(about) => <p>{about()}</p>}</Show>
      <Show when={cask()}>
        {(found) => (
          <Show
            when={found().hurdle}
            fallback={
              <Show
                when={found().needsTerminal}
                fallback={
                  <Button
                    onClick={() => {
                      start(movePlan([props.app]));
                    }}
                  >
                    Move to Homebrew
                  </Button>
                }
              >
                <Task
                  title="Move to Homebrew"
                  command={moveCommand(props.app.name)}
                  note={`${found().change} It asks for your password.`}
                />
              </Show>
            }
          >
            {(hurdle) => (
              <p class="text-muted-foreground">
                Can't move to Homebrew yet. {hurdle()}
              </p>
            )}
          </Show>
        )}
      </Show>
      <Rule />
      <Facts facts={facts()} />
    </>
  );
};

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
  const { changedAt, only, type } = entry.file;
  return changedAt === null
    ? only || fileKinds[type]
    : `Changed ${when.format(changedAt)}`;
};

/** Text needs more room than facts. */
const hasContents = (entry: Entry | undefined) =>
  entry?.type === "file" ||
  (entry?.type === "item" && readable(entry.item) !== undefined);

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
                <Switch>
                  <Match when={ifType(entry(), "item")}>
                    {(found) => <ItemDetail item={found().item} />}
                  </Match>
                  <Match when={ifType(entry(), "file")}>
                    {(found) => <FileDetail file={found().file} />}
                  </Match>
                  <Match when={ifType(entry(), "other")}>
                    {(found) => <OtherDetail app={found().app} />}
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
