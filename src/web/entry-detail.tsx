import { useAtomSet, useAtomValue } from "@effect/atom-solid";
import type { JSX } from "@solidjs/web";
import { Match, Show, Switch } from "solid-js";

import type { Item, TrackedFile } from "../shared/domain.ts";
import { singular } from "../shared/groups.ts";
import { Badge } from "./components/ui/badge.tsx";
import { Button } from "./components/ui/button.tsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "./components/ui/sheet.tsx";
import { canKeep, useDecide } from "./decide.ts";
import {
  entryName,
  ifType,
  installAtom,
  openEntryAtom,
  openIdAtom,
} from "./state.ts";
import type { Entry } from "./state.ts";
import { Command } from "./tips.tsx";

const Block = (props: {
  readonly title: string;
  readonly children: JSX.Element;
}) => (
  <section class="grid gap-2">
    <h3 class="font-medium">{props.title}</h3>
    {props.children}
  </section>
);

const Decision = (props: { readonly item: Item }) => {
  const decide = useDecide();
  const line = () =>
    typeof props.item.keep === "string" ? undefined : props.item.keep.line;
  const whyNot = () =>
    typeof props.item.keep === "string" ? props.item.keep : undefined;
  return (
    <div class="grid gap-3">
      <div class="flex flex-wrap gap-2">
        <Show when={canKeep(props.item)}>
          <Button
            size="lg"
            onClick={() => {
              decide(props.item.title, [props.item], "keep");
            }}
          >
            Keep
          </Button>
        </Show>
        <Button
          size="lg"
          variant="outline"
          onClick={() => {
            decide(props.item.title, [props.item], "ignore");
          }}
        >
          Ignore
        </Button>
      </div>
      <Show
        when={line()}
        fallback={<p class="text-muted-foreground">{whyNot()}</p>}
      >
        {(text) => (
          <p class="text-muted-foreground">
            Keep adds{" "}
            <code class="text-foreground text-[0.8125rem] wrap-anywhere">
              {text()}
            </code>
          </p>
        )}
      </Show>
    </div>
  );
};

const Status = (props: { readonly item: Item }) => {
  const install = useAtomSet(() => installAtom);
  return (
    <Switch>
      <Match when={props.item.state === "listed"}>
        <Badge variant="secondary">On your list</Badge>
      </Match>
      <Match when={props.item.state === "ignored"}>
        <div class="grid justify-items-start gap-2">
          <Badge variant="outline">Ignored</Badge>
          <p class="text-muted-foreground">
            {props.item.note || "To undo, delete its line in agents.toml."}
          </p>
        </div>
      </Match>
      <Match when={props.item.state === "missing"}>
        <div class="grid justify-items-start gap-3">
          <Badge variant="destructive">Missing here</Badge>
          <Button
            size="lg"
            onClick={() => {
              install();
            }}
          >
            Install
          </Button>
        </div>
      </Match>
    </Switch>
  );
};

const ItemDetail = (props: { readonly item: Item }) => (
  <>
    <Show when={props.item.about}>
      {(about) => <p class="text-base leading-normal">{about()}</p>}
    </Show>
    <Show
      when={props.item.state === "unlisted"}
      fallback={<Status item={props.item} />}
    >
      <Decision item={props.item} />
    </Show>
    <Show when={props.item.uninstall}>
      {(command) => (
        <Block title="Uninstall">
          <Command text={command()} />
          <Show when={props.item.state === "listed"}>
            <p class="text-muted-foreground">
              Then delete its line from the list.
            </p>
          </Show>
        </Block>
      )}
    </Show>
  </>
);

const FileDetail = (props: { readonly file: TrackedFile }) => (
  <>
    <p class="text-muted-foreground">
      Synced to your private repo. Keep passwords out.
    </p>
    <Block title="Earlier versions">
      <Command text={`dot history ${props.file.path}`} />
    </Block>
    <Block title="Undo the last change">
      <Command text={`dot undo ${props.file.path}`} />
    </Block>
  </>
);

const when = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "long",
  timeStyle: "short",
});

const subtitle = (entry: Entry) => {
  switch (entry.type) {
    case "item": {
      const { kind, name, note, state, title } = entry.item;
      return [
        singular[kind],
        ...(name === title ? [] : [name]),
        ...(note !== "" && state !== "ignored" ? [note] : []),
      ].join(", ");
    }
    case "file": {
      const { changedAt, type } = entry.file;
      if (type === "absent") {
        return "Tracked, but not on this machine";
      }
      return changedAt === null
        ? "Tracked folder"
        : `Last changed ${when.format(changedAt)}`;
    }
    case "other": {
      return "Not installed by Homebrew, so not on any list";
    }
    default: {
      return entry satisfies never;
    }
  }
};

const homepage = (entry: Entry) =>
  entry.type === "item" ? (entry.item.homepage ?? undefined) : undefined;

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
      <SheetContent class="w-full gap-6 overflow-y-auto p-6 sm:max-w-md">
        <Show when={selected()}>
          {(entry) => (
            <>
              <SheetHeader class="gap-1 p-0 pr-8">
                <SheetTitle class="text-xl wrap-anywhere">
                  {entryName(entry())}
                </SheetTitle>
                <SheetDescription class="wrap-anywhere">
                  {subtitle(entry())}
                </SheetDescription>
                <Show when={homepage(entry())}>
                  {(url) => (
                    <a
                      class="justify-self-start underline underline-offset-4"
                      href={url()}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Website
                    </a>
                  )}
                </Show>
              </SheetHeader>
              <Switch>
                <Match when={ifType(entry(), "item")}>
                  {(found) => <ItemDetail item={found().item} />}
                </Match>
                <Match when={ifType(entry(), "file")}>
                  {(found) => <FileDetail file={found().file} />}
                </Match>
              </Switch>
            </>
          )}
        </Show>
      </SheetContent>
    </Sheet>
  );
};
