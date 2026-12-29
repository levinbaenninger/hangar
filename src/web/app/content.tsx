import { useAtomValue } from "@effect/atom-solid";
import type { JSX } from "@solidjs/web";
import { Errored, For, Loading, Show } from "solid-js";

import { TerminalCommand } from "../components/terminal-command.tsx";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../components/ui/alert.tsx";
import { Button } from "../components/ui/button.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "../components/ui/empty.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { messageOf } from "../format.ts";
import { connectionAtom } from "../state/connection.ts";
import { overviewAtom } from "../state/overview.ts";
import { useRefresh } from "../state/refresh.ts";
import { useSettled } from "../state/results.ts";

const Skeletons = () => (
  <output class="grid gap-2" aria-label="Checking this machine">
    <For each={[...Array.from({ length: 9 }).keys()]}>
      {() => <Skeleton class="h-11 w-full" />}
    </For>
  </output>
);

const Disconnected = () => (
  <Empty>
    <EmptyHeader>
      <EmptyTitle>Hangar is not running</EmptyTitle>
      <EmptyDescription>This page returns when it does.</EmptyDescription>
    </EmptyHeader>
    <EmptyContent>
      <TerminalCommand text="hangar open" />
    </EmptyContent>
  </Empty>
);

const Failure = (props: {
  readonly error: unknown;
  readonly onRetry: () => void;
}) => (
  <Alert variant="destructive">
    <AlertTitle>That did not work</AlertTitle>
    <AlertDescription class="grid justify-items-start gap-3">
      <p>{messageOf(props.error)}</p>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          props.onRetry();
        }}
      >
        Try again
      </Button>
    </AlertDescription>
  </Alert>
);

/** Every page needs to know what is installed, so none starts without it. */
const WhenChecked = (props: { readonly children: JSX.Element }) => {
  const overview = useSettled(() => overviewAtom);
  return <Show when={overview()}>{props.children}</Show>;
};

/** The page itself, or why there is none to show yet. */
export const Content = (props: { readonly children: JSX.Element }) => {
  const connection = useAtomValue(() => connectionAtom);
  const { refresh } = useRefresh();
  return (
    <Show when={connection()?.isOpen !== false} fallback={<Disconnected />}>
      <Errored
        fallback={(error, reset) => (
          <Failure
            error={error()}
            onRetry={() => {
              refresh();
              reset();
            }}
          />
        )}
      >
        <Loading fallback={<Skeletons />}>
          <WhenChecked>{props.children}</WhenChecked>
        </Loading>
      </Errored>
    </Show>
  );
};
