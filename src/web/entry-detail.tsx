import { useAtomSet, useAtomValue } from "@effect/atom-solid";
import type { JSX } from "@solidjs/web";
import { Match, Show, Switch, createSignal } from "solid-js";

import { kindTitles } from "../shared/domain.ts";
import type { Item, Kind, ListLine, TrackedFile } from "../shared/domain.ts";
import { Button } from "./components/ui/button.tsx";
import { Kbd } from "./components/ui/kbd.tsx";
import { useDecide } from "./decide.ts";
import type { ItemEntry } from "./decide.ts";
import { ifType, installAtom, selectedAtom } from "./state.ts";
import type { Entry } from "./state.ts";

const singular: Record<Kind, string> = {
  app: "App",
  mcp: "MCP server",
  npm: "npm tool",
  plugin: "Claude plugin",
  skill: "Skill",
  tool: "Command line tool",
};

const Command = (props: { readonly text: string }) => {
  const [copied, setCopied] = createSignal(false);
  const copy = async () => {
    await navigator.clipboard.writeText(props.text);
    setCopied(true);
    setTimeout(() => {
      setCopied(false);
    }, 1500);
  };
  return (
    <div class="bg-muted flex items-start gap-2 rounded-lg py-1.5 pr-1.5 pl-3">
      <code class="min-w-0 flex-1 py-0.5 text-[0.8125rem] wrap-anywhere">
        {props.text}
      </code>
      <Button
        size="xs"
        variant="ghost"
        onClick={copy}
        aria-label={`Copy: ${props.text}`}
      >
        {copied() ? "Copied" : "Copy"}
      </Button>
    </div>
  );
};

const Block = (props: {
  readonly title: string;
  readonly children: JSX.Element;
}) => (
  <section class="grid gap-2">
    <h3 class="text-sm font-medium">{props.title}</h3>
    {props.children}
  </section>
);

const Line = (props: { readonly line: ListLine }) => (
  <p class="text-muted-foreground text-sm">
    Keep adds this to {props.line.file}:{" "}
    <code class="text-foreground text-[0.8125rem] wrap-anywhere">
      {props.line.line}
    </code>
  </p>
);

const Decision = (props: { readonly entry: ItemEntry }) => {
  const decide = useDecide();
  const line = () => {
    const { keep } = props.entry.item;
    return typeof keep === "string" ? undefined : keep;
  };
  const whyNot = () => {
    const { keep } = props.entry.item;
    return typeof keep === "string" ? keep : undefined;
  };
  return (
    <div class="grid gap-4">
      <div class="flex flex-wrap gap-2">
        <Show when={line()}>
          <Button
            size="lg"
            onClick={() => {
              decide([props.entry], "keep");
            }}
          >
            Keep it{" "}
            <Kbd class="bg-primary-foreground/15 text-primary-foreground">
              K
            </Kbd>
          </Button>
        </Show>
        <Button
          size="lg"
          variant="outline"
          onClick={() => {
            decide([props.entry], "ignore");
          }}
        >
          Ignore it <Kbd>I</Kbd>
        </Button>
      </div>
      <div class="grid gap-1.5">
        <Show
          when={line()}
          fallback={<p class="text-muted-foreground text-sm">{whyNot()}</p>}
        >
          {(found) => <Line line={found()} />}
        </Show>
        <p class="text-muted-foreground text-sm">
          <Show when={line()}>
            Kept items are installed again when you set up a new machine.{" "}
          </Show>
          Ignored items stay installed here and are not asked about again.
        </p>
      </div>
    </div>
  );
};

const Status = (props: { readonly item: Item }) => {
  const install = useAtomSet(() => installAtom);
  return (
    <Switch>
      <Match when={props.item.state === "listed"}>
        <p class="text-sm">On your list and installed.</p>
      </Match>
      <Match when={props.item.state === "ignored"}>
        <p class="text-sm">
          Ignored{props.item.note && `: ${props.item.note}`}. To be asked again,
          delete its line under <code>[ignore]</code> in agents.toml.
        </p>
      </Match>
      <Match when={props.item.state === "missing"}>
        <div class="grid justify-items-start gap-3">
          <p class="text-sm">
            On your list, but not installed on this machine.
          </p>
          <Button
            size="lg"
            onClick={() => {
              install();
            }}
          >
            Install what's missing
          </Button>
        </div>
      </Match>
    </Switch>
  );
};

const ItemDetail = (props: { readonly entry: ItemEntry }) => (
  <>
    <Show when={props.entry.item.about}>
      {(about) => <p class="max-w-[65ch] text-base">{about()}</p>}
    </Show>
    <Show
      when={props.entry.item.state === "unlisted"}
      fallback={<Status item={props.entry.item} />}
    >
      <Decision entry={props.entry} />
    </Show>
    <Show when={props.entry.item.uninstall}>
      {(command) => (
        <Block title="Don't need it?">
          <p class="text-muted-foreground text-sm">
            Run this in a terminal
            {props.entry.item.state === "listed" &&
              ", then delete its line from the list"}
            .
          </p>
          <Command text={command()} />
        </Block>
      )}
    </Show>
  </>
);

const FileDetail = (props: { readonly file: TrackedFile }) => (
  <>
    <p class="max-w-[65ch] text-base">
      Edit this directly. Every change is saved and pushed within a few minutes,
      so keep passwords and keys out of it.
    </p>
    <Block title="See earlier versions">
      <Command text={`dot history ${props.file.path}`} />
    </Block>
    <Block title="Go back to the previous version">
      <Command text={`dot undo ${props.file.path}`} />
    </Block>
  </>
);

const when = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "long",
  timeStyle: "short",
});

const fileNote = ({ changedAt, type }: TrackedFile) => {
  if (type === "absent") {
    return "Tracked, but not on this machine";
  }
  return changedAt === null
    ? "Tracked folder"
    : `Last changed ${when.format(changedAt)}`;
};

const title = (entry: Entry) => {
  switch (entry.type) {
    case "item": {
      return { name: entry.item.name, note: singular[entry.item.kind] };
    }
    case "file": {
      return { name: entry.file.path, note: fileNote(entry.file) };
    }
    case "other": {
      return { name: entry.name, note: "App" };
    }
    default: {
      return entry satisfies never;
    }
  }
};

const source = (entry: Entry) =>
  entry.type === "item" && entry.item.state !== "ignored"
    ? entry.item.note
    : "";

const homepage = (entry: Entry) =>
  entry.type === "item" ? (entry.item.homepage ?? undefined) : undefined;

export const EntryDetail = (props: { readonly onBack: () => void }) => {
  const selected = useAtomValue(() => selectedAtom);
  return (
    <Show when={selected()}>
      {(entry) => (
        <article
          class="grid content-start gap-6"
          aria-label={title(entry()).name}
        >
          <Button
            class="justify-self-start md:hidden"
            variant="outline"
            onClick={props.onBack}
          >
            Back to the list
          </Button>
          <header class="grid gap-1">
            <h2 class="text-2xl font-medium text-balance wrap-anywhere">
              {title(entry()).name}
            </h2>
            <p class="text-muted-foreground text-sm wrap-anywhere">
              {title(entry()).note}
              <Show when={source(entry())}>
                {(from) => <> from {from()}</>}
              </Show>
              <Show when={homepage(entry())}>
                {(url) => (
                  <>
                    ,{" "}
                    <a
                      class="text-foreground underline underline-offset-4"
                      href={url()}
                      target="_blank"
                      rel="noreferrer"
                    >
                      website
                    </a>
                  </>
                )}
              </Show>
            </p>
          </header>
          <Switch>
            <Match when={ifType(entry(), "item")}>
              {(item) => <ItemDetail entry={item()} />}
            </Match>
            <Match when={ifType(entry(), "file")}>
              {(file) => <FileDetail file={file().file} />}
            </Match>
            <Match when={entry().type === "other"}>
              <p class="max-w-[65ch] text-base">
                Installed from the App Store, by Apple or as a download.{" "}
                {kindTitles.app} like this are not managed here, so install and
                remove them yourself.
              </p>
            </Match>
          </Switch>
        </article>
      )}
    </Show>
  );
};
