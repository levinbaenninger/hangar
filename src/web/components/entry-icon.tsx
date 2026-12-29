import { useAtomValue } from "@effect/atom-solid";
import { Show } from "solid-js";

import { iconsAtom } from "../state/overview.ts";
import type { Page } from "../state/pages.ts";
import { Icon } from "./icons.tsx";

/** The picture of an app, or the symbol of its kind. */
export const EntryIcon = (props: {
  readonly id: string;
  readonly page: Page;
  readonly isLarge?: boolean;
}) => {
  const icons = useAtomValue(() => iconsAtom);
  const size = () => (props.isLarge === true ? "size-10" : "size-8");
  return (
    <Show
      when={icons()[props.id]}
      fallback={
        <span
          class={[
            "bg-muted text-muted-foreground grid shrink-0 place-items-center rounded-lg",
            size(),
          ]}
        >
          <Icon
            name={props.page}
            class={props.isLarge === true ? "size-5" : "size-4"}
          />
        </span>
      }
    >
      {(icon) => <img src={icon()} alt="" class={["shrink-0", size()]} />}
    </Show>
  );
};
