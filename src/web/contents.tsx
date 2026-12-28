import { For, Loading, Show, createMemo } from "solid-js";

import type { Readable } from "../shared/domain.ts";
import { Skeleton } from "./components/ui/skeleton.tsx";
import { usePanel } from "./panel.ts";
import { useSettled } from "./settled.ts";
import { contentsAtom, contentsId } from "./state.ts";
import { CopyButton } from "./tips.tsx";

interface Line {
  readonly look: "plain" | "strong" | "quiet";
  readonly text: string;
}

/** Headings stand out in Markdown, comments step back everywhere else. */
const toLines = (text: string, name: string): readonly Line[] => {
  const lines = text.replace(/\n$/u, "").split("\n");
  if (!name.endsWith(".md")) {
    return lines.map((line) => ({
      look: /^\s*(?:#|\/\/|--)/u.test(line) ? "quiet" : "plain",
      text: line,
    }));
  }
  const end = lines[0] === "---" ? lines.indexOf("---", 1) : -1;
  let isCode = false;
  return lines.map((line, index): Line => {
    if (line.startsWith("```")) {
      isCode = !isCode;
      return { look: "quiet", text: line };
    }
    if (index <= end) {
      return { look: "quiet", text: line };
    }
    const isHeading = !isCode && /^#{1,6}\s/u.test(line);
    return { look: isHeading ? "strong" : "plain", text: line };
  });
};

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
    contentsAtom(contentsId(props.target.type, props.target.name, panel.file()))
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
          <pre class="bg-muted/60 rounded-lg p-4 font-mono text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap">
            <For each={found()}>
              {(line) => (
                <div
                  class={{
                    "font-semibold": line.look === "strong",
                    "min-h-[1lh]": true,
                    "text-muted-foreground": line.look === "quiet",
                  }}
                >
                  {line.text}
                </div>
              )}
            </For>
          </pre>
        )}
      </Show>
    </>
  );
};

/** The text of a skill, a plugin or a tracked file. */
export const ContentsPart = (props: {
  readonly target: Omit<Readable, "path">;
}) => (
  <section class="grid grid-cols-[minmax(0,1fr)] gap-2" aria-label="Contents">
    <Loading on={props.target.name} fallback={<Skeleton class="h-64 w-full" />}>
      <Text target={props.target} />
    </Loading>
  </section>
);
