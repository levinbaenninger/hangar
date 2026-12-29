import { useAtomValue } from "@effect/atom-solid";
import type { JSX } from "@solidjs/web";
import { Errored, For, Loading, Show, createSignal } from "solid-js";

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
import { SidebarInset, SidebarProvider } from "../components/ui/sidebar.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { Toaster } from "../components/ui/toast.tsx";
import { EntryDetail } from "../detail/entry-detail.tsx";
import { messageOf } from "../format.ts";
import { Palette } from "../palette/palette.tsx";
import { connectionAtom } from "../state/connection.ts";
import { overviewAtom } from "../state/overview.ts";
import { useRefresh } from "../state/refresh.ts";
import { useSettled } from "../state/results.ts";
import { TaskDialog } from "../tasks/task-dialog.tsx";
import { Router } from "./router.tsx";
import { readSetting, writeSetting } from "./settings.ts";
import { AppSidebar } from "./sidebar.tsx";
import { TopBar } from "./top-bar.tsx";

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
      <TerminalCommand text="dot open" />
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

const Content = (props: { readonly children: JSX.Element }) => {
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

const [isSidebarOpen, setSidebarOpen] = createSignal(
  readSetting("sidebar") !== "closed"
);

export const App = () => (
  <Router>
    {(props) => (
      <SidebarProvider
        open={isSidebarOpen()}
        onOpenChange={(isOpen) => {
          setSidebarOpen(isOpen);
          writeSetting("sidebar", isOpen ? "open" : "closed");
        }}
      >
        <AppSidebar />
        <SidebarInset class="min-w-0">
          <TopBar />
          <div class="mx-auto w-full max-w-3xl px-4 pt-6 pb-16 text-sm sm:px-8">
            <Content>{props.children}</Content>
          </div>
        </SidebarInset>
        <EntryDetail />
        <TaskDialog />
        <Palette />
        <Toaster side="bottom" align="center" />
      </SidebarProvider>
    )}
  </Router>
);
