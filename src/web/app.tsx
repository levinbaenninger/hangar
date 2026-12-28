import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-solid";
import { Cause, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { For, Match, Switch, createMemo } from "solid-js";

import { AppSidebar } from "./app-sidebar.tsx";
import { Alert, AlertDescription, AlertTitle } from "./components/ui/alert.tsx";
import { Button } from "./components/ui/button.tsx";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "./components/ui/sidebar.tsx";
import { Skeleton } from "./components/ui/skeleton.tsx";
import { Toaster } from "./components/ui/toast.tsx";
import { EntryDetail } from "./entry-detail.tsx";
import { ListPage, SearchPage } from "./entry-list.tsx";
import { InstallDialog } from "./install-dialog.tsx";
import { MachinesPage } from "./machines.tsx";
import {
  decisionsAtom,
  networkAtom,
  overviewAtom,
  pageAtom,
  searchAtom,
} from "./state.ts";
import { TodayPage } from "./today.tsx";

const Loading = () => (
  <output class="grid gap-3" aria-label="Checking what is installed">
    <Skeleton class="mb-5 h-8 w-72 max-w-full" />
    <For each={[...Array.from({ length: 7 }).keys()]}>
      {() => <Skeleton class="h-12 w-full" />}
    </For>
  </output>
);

const CheckAgain = () => {
  const overview = useAtomValue(() => overviewAtom);
  const network = useAtomValue(() => networkAtom);
  const refreshOverview = useAtomRefresh(() => overviewAtom);
  const refreshNetwork = useAtomRefresh(() => networkAtom);
  const setDecisions = useAtomSet(() => decisionsAtom);
  const isBusy = () => overview().waiting || network().waiting;
  return (
    <Button
      variant="ghost"
      class="ml-auto"
      disabled={isBusy()}
      onClick={() => {
        setDecisions({});
        refreshOverview();
        refreshNetwork();
      }}
    >
      {isBusy() ? "Checking" : "Check again"}
    </Button>
  );
};

const Content = () => {
  const overview = useAtomValue(() => overviewAtom);
  const page = useAtomValue(() => pageAtom);
  const search = useAtomValue(() => searchAtom);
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
      <Match when={page() === "machines" && search() === ""}>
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
      <Match when={search().trim() !== ""}>
        <SearchPage />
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

export const App = () => (
  <SidebarProvider>
    <AppSidebar />
    <SidebarInset class="min-w-0">
      <div class="mx-auto w-full max-w-3xl px-4 pb-16 sm:px-8">
        <div class="-mx-2 flex items-center py-3">
          <SidebarTrigger class="size-11 md:hidden" />
          <CheckAgain />
        </div>
        <Content />
      </div>
    </SidebarInset>
    <EntryDetail />
    <InstallDialog />
    <Toaster side="bottom" align="center" />
  </SidebarProvider>
);
