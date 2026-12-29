import { Show } from "solid-js";

import type { TrackedFile } from "../../shared/domain.ts";
import { quoted } from "../format.ts";
import { ContentsPart } from "./contents.tsx";
import { CommandPart, Rule } from "./parts.tsx";

export const FileDetail = (props: { readonly file: TrackedFile }) => (
  <>
    <p>Synced to your private repo, so keep passwords out.</p>
    <Rule />
    <CommandPart
      title="Earlier versions"
      command={`dot history ${quoted(props.file.path)}`}
    />
    <CommandPart
      title="Undo the last change"
      command={`dot undo ${quoted(props.file.path)}`}
    />
    <Show when={props.file.type !== "absent"}>
      <Rule />
      <ContentsPart target={{ name: props.file.path, type: "file" }} />
    </Show>
  </>
);
