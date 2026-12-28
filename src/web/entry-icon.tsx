import { useAtomValue } from "@effect/atom-solid";
import { Show } from "solid-js";

import { PageIcon } from "./icons.tsx";
import { iconsAtom } from "./state.ts";
import type { Page } from "./state.ts";

/** The picture of an app, or the symbol of its kind. */
export const EntryIcon = (props: {
  readonly id: string;
  readonly page: Page;
}) => {
  const icons = useAtomValue(() => iconsAtom);
  return (
    <Show
      when={icons()[props.id]}
      fallback={
        <span class="bg-muted text-muted-foreground grid size-9 shrink-0 place-items-center rounded-lg">
          <PageIcon page={props.page} class="size-4.5" />
        </span>
      }
    >
      {(icon) => <img src={icon()} alt="" class="size-9 shrink-0" />}
    </Show>
  );
};
