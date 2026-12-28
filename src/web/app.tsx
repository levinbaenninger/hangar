import {
  useAtom,
  useAtomRefresh,
  useAtomSet,
  useAtomValue,
} from "@effect/atom-solid";
import { Cause, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import {
  For,
  Match,
  Show,
  Switch,
  createMemo,
  createSignal,
  onSettled,
} from "solid-js";

import { kindTitles } from "../shared/domain.ts";
import { Alert, AlertDescription, AlertTitle } from "./components/ui/alert.tsx";
import { Button } from "./components/ui/button.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "./components/ui/empty.tsx";
import { InputGroup, InputGroupInput } from "./components/ui/input-group.tsx";
import { Skeleton } from "./components/ui/skeleton.tsx";
import { Tabs, TabsList, TabsTrigger } from "./components/ui/tabs.tsx";
import { Toaster } from "./components/ui/toast.tsx";
import { useDecide } from "./decide.ts";
import { EntryDetail } from "./entry-detail.tsx";
import { EntryList } from "./entry-list.tsx";
import { InstallDialog } from "./install-dialog.tsx";
import {
  clickedAtom,
  countAtom,
  installAtom,
  missingAtom,
  overviewAtom,
  searchAtom,
  selectedAtom,
  syncAtom,
  viewAtom,
  visibleAtom,
} from "./state.ts";
import type { View } from "./state.ts";

const views: readonly { readonly view: View; readonly title: string }[] = [
  { title: "To decide", view: "decide" },
  { title: "Everything", view: "all" },
  { title: "Files", view: "files" },
];

const SyncStatus = () => {
  const sync = useAtomValue(() => syncAtom);
  const problems = createMemo(() => {
    const found = Option.getOrElse(AsyncResult.value(sync()), () => []);
    return found.length > 0 ? found : undefined;
  });
  const stopped = () => AsyncResult.isFailure(sync()) && !sync().waiting;
  return (
    <Switch>
      <Match when={stopped()}>
        <Alert variant="destructive">
          <AlertTitle>This page is no longer connected</AlertTitle>
          <AlertDescription>
            Run <code>dot open</code> again to get a new one.
          </AlertDescription>
        </Alert>
      </Match>
      <Match when={problems()}>
        {(found) => (
          <Alert variant="destructive">
            <AlertTitle>Your files need attention</AlertTitle>
            <AlertDescription>
              <For each={found()}>{(problem) => <p>{problem}</p>}</For>
            </AlertDescription>
          </Alert>
        )}
      </Match>
    </Switch>
  );
};

/** What the page is for, in the state it is in now. */
const Summary = () => {
  const overview = useAtomValue(() => overviewAtom);
  const undecided = useAtomValue(() => countAtom("decide"));
  const sync = useAtomValue(() => syncAtom);
  const isSaved = () =>
    AsyncResult.isSuccess(sync()) &&
    Option.exists(
      AsyncResult.value(sync()),
      (problems) => problems.length === 0
    );
  return (
    <p class="text-muted-foreground max-w-[65ch] text-sm">
      <Show
        when={Option.isSome(AsyncResult.value(overview()))}
        fallback="Checking what is installed here."
      >
        {undecided() === 0
          ? "Everything installed here is on your list or ignored."
          : `${undecided() === 1 ? "One item is" : `${undecided()} items are`} installed but not on your list. Keep what you want on a new machine and ignore the rest.`}
        <Show when={isSaved()}> Your files are saved and pushed.</Show>
      </Show>
    </p>
  );
};

const Missing = () => {
  const missing = useAtomValue(() => missingAtom);
  const install = useAtomSet(() => installAtom);
  return (
    <Show when={missing().length > 0}>
      <Alert class="flex flex-wrap items-center gap-3">
        <div class="min-w-60 flex-1">
          <AlertTitle>
            {missing().length === 1
              ? "One item is"
              : `${missing().length} items are`}{" "}
            missing here
          </AlertTitle>
          <AlertDescription>{missing().join(", ")}</AlertDescription>
        </div>
        <Button
          onClick={() => {
            install();
          }}
        >
          Install what's missing
        </Button>
      </Alert>
    </Show>
  );
};

/** Kinds that could not be checked, so their absence is not taken for "nothing there". */
const Unchecked = () => {
  const overview = useAtomValue(() => overviewAtom);
  const failed = createMemo(() =>
    Option.match(AsyncResult.value(overview()), {
      onNone: () => [],
      onSome: ({ sections }) =>
        sections.filter((section) => section.error !== null),
    })
  );
  return (
    <For each={failed()}>
      {(section) => (
        <Alert variant="destructive">
          <AlertTitle>Could not check: {kindTitles[section.kind]}</AlertTitle>
          <AlertDescription>{section.error}</AlertDescription>
        </Alert>
      )}
    </For>
  );
};

const Loading = () => (
  <output class="grid gap-2" aria-label="Checking what is installed">
    <For each={[...Array.from({ length: 9 }).keys()]}>
      {() => <Skeleton class="h-11 w-full" />}
    </For>
  </output>
);

const Nothing = () => {
  const [search, setSearch] = useAtom(() => searchAtom);
  const setView = useAtomSet(() => viewAtom);
  return (
    <Empty class="col-span-full">
      <Show
        when={search()}
        fallback={
          <>
            <EmptyHeader>
              <EmptyTitle>Nothing left to decide</EmptyTitle>
              <EmptyDescription>
                Everything installed here is on your list or ignored.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button
                variant="outline"
                onClick={() => {
                  setView("all");
                }}
              >
                Show everything
              </Button>
            </EmptyContent>
          </>
        }
      >
        <EmptyHeader>
          <EmptyTitle>No match for "{search()}"</EmptyTitle>
          <EmptyDescription>
            Try another word, or look in another tab.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button
            variant="outline"
            onClick={() => {
              setSearch("");
            }}
          >
            Clear search
          </Button>
        </EmptyContent>
      </Show>
    </Empty>
  );
};

const Count = (props: { readonly view: View }) => {
  const overview = useAtomValue(() => overviewAtom);
  const count = useAtomValue(() => countAtom(props.view));
  return (
    <Show when={Option.isSome(AsyncResult.value(overview()))}>
      <span class="text-muted-foreground tabular-nums">{count()}</span>
    </Show>
  );
};

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  target.closest("input, textarea, [role=dialog]") !== null;

export const App = () => {
  const overview = useAtomValue(() => overviewAtom);
  const refresh = useAtomRefresh(() => overviewAtom);
  const visible = useAtomValue(() => visibleAtom);
  const selected = useAtomValue(() => selectedAtom);
  const click = useAtomSet(() => clickedAtom);
  const [view, setView] = useAtom(() => viewAtom);
  const [search, setSearch] = useAtom(() => searchAtom);
  const decide = useDecide();
  /** On a narrow window the detail replaces the list. */
  const [open, setOpen] = createSignal(false);

  const loaded = createMemo(() =>
    Option.getOrUndefined(AsyncResult.value(overview()))
  );
  const failure = createMemo(() => {
    const now = overview();
    return AsyncResult.isFailure(now)
      ? String(Cause.squash(now.cause))
      : undefined;
  });

  const onKey = (event: KeyboardEvent) => {
    const entry = selected();
    const plain = !(event.metaKey || event.ctrlKey || event.altKey);
    if (!plain || isTyping(event.target) || entry?.type !== "item") {
      return;
    }
    const key = event.key.toLowerCase();
    if (entry.item.state !== "unlisted" || (key !== "k" && key !== "i")) {
      return;
    }
    if (key === "i" || typeof entry.item.keep !== "string") {
      event.preventDefault();
      decide([entry], key === "k" ? "keep" : "ignore");
    }
  };

  onSettled(() => {
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("keydown", onKey);
    };
  });

  return (
    <div class="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-5 px-4 py-6 md:px-8 md:py-8">
      <header class="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div class="mr-auto grid min-w-0 gap-1">
          <h1 class="text-xl font-medium wrap-anywhere">
            {loaded()?.host ?? "This machine"}
          </h1>
          <Summary />
        </div>
        <Button
          variant="ghost"
          onClick={() => {
            refresh();
          }}
          disabled={overview().waiting}
        >
          {overview().waiting ? "Checking" : "Check again"}
        </Button>
      </header>
      <SyncStatus />
      <Unchecked />
      <div class={open() ? "max-md:hidden" : ""}>
        <Missing />
      </div>
      <div
        class={`flex flex-wrap items-center gap-3 ${open() ? "max-md:hidden" : ""}`}
      >
        <Tabs
          value={view()}
          onValueChange={(next) => {
            setView(views.find((tab) => tab.view === next)?.view ?? "decide");
            click(undefined);
            setOpen(false);
          }}
        >
          <TabsList
            aria-label="What to show"
            class="max-w-full flex-wrap group-data-horizontal/tabs:h-auto"
          >
            <For each={views}>
              {(tab) => (
                <TabsTrigger value={tab.view} class="min-h-6.5 px-3">
                  {tab.title} <Count view={tab.view} />
                </TabsTrigger>
              )}
            </For>
          </TabsList>
        </Tabs>
        <InputGroup class="w-full sm:ml-auto sm:w-72">
          <InputGroupInput
            type="search"
            aria-label="Search"
            placeholder="Search"
            value={search()}
            onValueChange={(value) => {
              setSearch(value);
              setOpen(false);
            }}
          />
        </InputGroup>
      </div>
      <Switch>
        <Match when={loaded() && visible().length > 0}>
          <main class="grid grid-cols-[minmax(0,1fr)] gap-x-10 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
            <div class={open() ? "max-md:hidden" : ""}>
              <EntryList
                onOpen={() => {
                  setOpen(true);
                }}
              />
            </div>
            <div
              class={`md:sticky md:top-8 md:max-h-[calc(100dvh-4rem)] md:self-start md:overflow-y-auto md:p-1 ${open() ? "" : "max-md:hidden"}`}
            >
              <EntryDetail
                onBack={() => {
                  setOpen(false);
                }}
              />
            </div>
          </main>
        </Match>
        <Match when={loaded()}>
          <Nothing />
        </Match>
        <Match when={failure()}>
          {(message) => (
            <Alert variant="destructive">
              <AlertTitle>Could not check this machine</AlertTitle>
              <AlertDescription>{message()}</AlertDescription>
            </Alert>
          )}
        </Match>
        <Match when={overview().waiting || !loaded()}>
          <Loading />
        </Match>
      </Switch>
      <InstallDialog />
      <Toaster side="bottom" align="center" />
    </div>
  );
};
