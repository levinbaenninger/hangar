import { useAtomValue } from "@effect/atom-solid";
import { Cause, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { For, Match, Switch, createMemo, createSignal } from "solid-js";

import { AppSidebar } from "./app-sidebar.tsx";
import { Alert, AlertDescription, AlertTitle } from "./components/ui/alert.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "./components/ui/empty.tsx";
import { SidebarInset, SidebarProvider } from "./components/ui/sidebar.tsx";
import { Skeleton } from "./components/ui/skeleton.tsx";
import { Toaster } from "./components/ui/toast.tsx";
import { EntryDetail } from "./entry-detail.tsx";
import { ListPage } from "./entry-list.tsx";
import { InstallDialog } from "./install-dialog.tsx";
import { MachinesPage } from "./machines.tsx";
import { Palette } from "./palette.tsx";
import { readSetting, writeSetting } from "./settings.ts";
import { connectionAtom, overviewAtom, pageAtom } from "./state.ts";
import { Command } from "./tips.tsx";
import { TodayPage } from "./today.tsx";
import { TopBar } from "./top-bar.tsx";

const Loading = () => (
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
      <Command text="dot open" />
    </EmptyContent>
  </Empty>
);

const Content = () => {
  const connection = useAtomValue(() => connectionAtom);
  const overview = useAtomValue(() => overviewAtom);
  const page = useAtomValue(() => pageAtom);
  const isLoaded = createMemo(() =>
    Option.isSome(AsyncResult.value(overview()))
  );
  const failure = createMemo(() => {
    const now = overview();
    return AsyncResult.isFailure(now)
      ? String(Cause.squash(now.cause))
      : undefined;
  });
  return (
    <Switch>
      <Match when={connection()?.isOpen === false}>
        <Disconnected />
      </Match>
      <Match when={page() === "machines"}>
        <MachinesPage />
      </Match>
      <Match when={!isLoaded() && failure()}>
        {(message) => (
          <Alert variant="destructive">
            <AlertTitle>Could not check this machine</AlertTitle>
            <AlertDescription>{message()}</AlertDescription>
          </Alert>
        )}
      </Match>
      <Match when={!isLoaded()}>
        <Loading />
      </Match>
      <Match when={page() === "today"}>
        <TodayPage />
      </Match>
      <Match when={true}>
        <ListPage page={page()} />
      </Match>
    </Switch>
  );
};

const [isSidebarOpen, setSidebarOpen] = createSignal(
  readSetting("sidebar") !== "closed"
);

export const App = () => (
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
        <Content />
      </div>
    </SidebarInset>
    <EntryDetail />
    <InstallDialog />
    <Palette />
    <Toaster side="bottom" align="center" />
  </SidebarProvider>
);
