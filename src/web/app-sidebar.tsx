import { useAtom, useAtomValue } from "@effect/atom-solid";
import { Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { For, Show, createMemo } from "solid-js";

import { daysUntil, kindTitles } from "../shared/domain.ts";
import type { Kind } from "../shared/domain.ts";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "./components/ui/sidebar.tsx";
import { PageIcon } from "./icons.tsx";
import {
  groupsAtom,
  networkAtom,
  overviewAtom,
  pageAtom,
  pageEntriesAtom,
  searchAtom,
  syncAtom,
} from "./state.ts";
import type { Page } from "./state.ts";

const kinds: readonly Kind[] = ["app", "tool", "skill", "plugin", "mcp", "npm"];

const NavItem = (props: {
  readonly page: Page;
  readonly title: string;
  readonly badge?: number | undefined;
}) => {
  const [page, setPage] = useAtom(() => pageAtom);
  const [search, setSearch] = useAtom(() => searchAtom);
  const sidebar = useSidebar();
  const isActive = () => page() === props.page && search() === "";
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={isActive()}
        aria-current={isActive() ? "page" : undefined}
        onClick={() => {
          setPage(props.page);
          setSearch("");
          sidebar.setOpenMobile(false);
          scrollTo({ top: 0 });
        }}
      >
        <PageIcon page={props.page} />
        <span>{props.title}</span>
      </SidebarMenuButton>
      <Show when={props.badge}>
        {(badge) => (
          <SidebarMenuBadge class="tabular-nums">{badge()}</SidebarMenuBadge>
        )}
      </Show>
    </SidebarMenuItem>
  );
};

const KindItem = (props: { readonly page: Page; readonly title: string }) => {
  const entries = useAtomValue(() => pageEntriesAtom(props.page));
  return (
    <NavItem page={props.page} title={props.title} badge={entries().length} />
  );
};

/** One line about the files, since that is what loses work when it breaks. */
const SyncLine = () => {
  const sync = useAtomValue(() => syncAtom);
  const text = createMemo(() => {
    const now = sync();
    if (AsyncResult.isFailure(now) && !now.waiting) {
      return "Not connected. Run dot open again.";
    }
    return Option.match(AsyncResult.value(now), {
      onNone: () => "Checking your files",
      onSome: (problems) =>
        problems.length === 0
          ? "Files saved and pushed"
          : "Files need attention",
    });
  });
  return <p class="text-muted-foreground">{text()}</p>;
};

export const AppSidebar = () => {
  const [search, setSearch] = useAtom(() => searchAtom);
  const groups = useAtomValue(() => groupsAtom);
  const network = useAtomValue(() => networkAtom);
  const overview = useAtomValue(() => overviewAtom);
  const others = useAtomValue(() => pageEntriesAtom("other"));
  const host = createMemo(
    () => Option.getOrUndefined(AsyncResult.value(overview()))?.host
  );
  const expiring = createMemo(() => {
    const machines =
      Option.getOrUndefined(AsyncResult.value(network()))?.machines ?? [];
    return machines.filter(
      ({ keyExpiry }) => daysUntil(keyExpiry, Date.now()) <= 30
    ).length;
  });
  return (
    <Sidebar>
      <SidebarHeader class="gap-3 p-3">
        <SidebarInput
          type="search"
          aria-label="Search everything"
          placeholder="Search"
          value={search()}
          onValueChange={(value) => {
            setSearch(value);
          }}
        />
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label="Pages">
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <NavItem page="today" title="Today" badge={groups().length} />
                <NavItem page="machines" title="Machines" badge={expiring()} />
                <KindItem page="files" title="Files" />
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          <SidebarGroup>
            <SidebarGroupLabel>Installed</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <For each={kinds}>
                  {(kind) => <KindItem page={kind} title={kindTitles[kind]} />}
                </For>
                <Show when={others().length > 0}>
                  <KindItem page="other" title="Other apps" />
                </Show>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </nav>
      </SidebarContent>
      <SidebarFooter class="gap-0.5 p-4 text-sm">
        <p class="truncate font-medium">{host() ?? "This machine"}</p>
        <SyncLine />
      </SidebarFooter>
    </Sidebar>
  );
};
