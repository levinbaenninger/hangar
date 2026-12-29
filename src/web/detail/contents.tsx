import { For, Loading, Show, createMemo } from "solid-js";

import type { Readable } from "../../shared/domain.ts";
import { CopyButton } from "../components/terminal-command.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { usePanel } from "../state/address.ts";
import { DotClient } from "../state/client.ts";
import { useSettled } from "../state/results.ts";
import { toLines } from "./highlight.ts";

const FilePicker = (props: {
  readonly files: readonly string[];
  readonly value: string;
  readonly onChange: (file: string) => void;
}) => (
  <select
    aria-label="File"
    class="hover:bg-muted focus-visible:ring-ring/50 -ml-1.5 min-w-0 flex-1 truncate rounded-md px-1.5 py-1 outline-none focus-visible:ring-[3px]"
    onChange={(event) => {
      props.onChange(event.currentTarget.value);
    }}
  >
    <For each={props.files}>
      {(file) => (
        <option value={file} selected={file === props.value}>
          {file}
        </option>
      )}
    </For>
  </select>
);

const Text = (props: { readonly target: Omit<Readable, "path"> }) => {
  const panel = usePanel();
  const contents = useSettled(() =>
    DotClient.query("Read", {
      name: props.target.name,
      path: panel.file(),
      type: props.target.type,
    })
  );
  const lines = createMemo(() => {
    const { location, text } = contents();
    return text === null ? undefined : toLines(text, location);
  });
  return (
    <>
      <div class="flex min-h-8 items-center gap-2">
        <Show
          when={contents().files.length > 1}
          fallback={
            <span class="text-muted-foreground min-w-0 flex-1 truncate">
              {contents().path || "Contents"}
            </span>
          }
        >
          <FilePicker
            files={contents().files}
            value={contents().path}
            onChange={panel.showFile}
          />
        </Show>
        <CopyButton text={contents().location} label="Copy path" />
      </div>
      <Show
        when={lines()}
        fallback={
          <p class="text-muted-foreground">This is no text, or too long.</p>
        }
      >
        {(found) => (
          <pre class="code bg-muted/60 rounded-lg p-4 font-mono text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap">
            <For each={found()}>
              {(line) => (
                <div class="min-h-[1lh]">
                  <For each={line}>
                    {(token) => <span style={token.style}>{token.text}</span>}
                  </For>
                </div>
              )}
            </For>
          </pre>
        )}
      </Show>
    </>
  );
};

/** The text of a skill, a plugin, a tracked file or an MCP server. */
export const ContentsPart = (props: {
  readonly target: Omit<Readable, "path">;
}) => (
  <section class="grid grid-cols-[minmax(0,1fr)] gap-2" aria-label="Contents">
    <Loading on={props.target.name} fallback={<Skeleton class="h-64 w-full" />}>
      <Text target={props.target} />
    </Loading>
  </section>
);
