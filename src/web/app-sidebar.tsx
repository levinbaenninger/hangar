import { useAtomValue } from "@effect/atom-solid";
import { Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { For, Show, createMemo } from "solid-js";

import { daysUntil } from "../shared/domain.ts";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "./components/ui/sidebar.tsx";
import { Icon, Logo } from "./icons.tsx";
import {
  connectionAtom,
  groupsAtom,
  installedPages,
  networkAtom,
  overviewAtom,
  pageAtom,
  pageEntriesAtom,
  pageTitles,
} from "./state.ts";
import type { Page } from "./state.ts";

const NavItem = (props: {
  readonly page: Page;
  readonly badge?: number | undefined;
}) => {
  const page = useAtomValue(() => pageAtom);
  const sidebar = useSidebar();
  const isActive = () => page() === props.page;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        as="a"
        href={`#${props.page}`}
        isActive={isActive()}
        tooltip={pageTitles[props.page]}
        aria-current={isActive() ? "page" : undefined}
        onClick={() => {
          sidebar.setOpenMobile(false);
        }}
      >
        <Icon name={props.page} />
        <span>{pageTitles[props.page]}</span>
      </SidebarMenuButton>
      <Show when={props.badge}>
        {(badge) => (
          <SidebarMenuBadge class="text-muted-foreground tabular-nums">
            {badge()}
          </SidebarMenuBadge>
        )}
      </Show>
    </SidebarMenuItem>
  );
};

const ListItem = (props: { readonly page: Page }) => {
  const entries = useAtomValue(() => pageEntriesAtom(props.page));
  return <NavItem page={props.page} badge={entries().length} />;
};

/** The machine, with a dot that says whether edits to files are safe. */
const Host = () => {
  const connection = useAtomValue(() => connectionAtom);
  const overview = useAtomValue(() => overviewAtom);
  const host = createMemo(
    () => Option.getOrUndefined(AsyncResult.value(overview()))?.host
  );
  const status = createMemo(() => {
    const now = connection();
    if (now === undefined) {
      return { color: "bg-muted-foreground/40", text: "Connecting" };
    }
    if (!now.isOpen) {
      return { color: "bg-muted-foreground/40", text: "Disconnected" };
    }
    return now.problems.length === 0
      ? { color: "bg-primary", text: "Synced" }
      : { color: "bg-warning", text: "Not synced" };
  });
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton as="a" href="#files" tooltip={status().text}>
          <span class="grid size-4 shrink-0 place-items-center">
            <span class={`size-2 rounded-full ${status().color}`} />
          </span>
          <span class="truncate">{host() ?? "This machine"}</span>
          <span class="text-muted-foreground ml-auto text-xs">
            {status().text}
          </span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
};

export const AppSidebar = () => {
  const groups = useAtomValue(() => groupsAtom);
  const network = useAtomValue(() => networkAtom);
  const others = useAtomValue(() => pageEntriesAtom("other"));
  const expiring = createMemo(() => {
    const machines =
      Option.getOrUndefined(AsyncResult.value(network()))?.machines ?? [];
    return machines.filter(
      ({ keyExpiry }) => daysUntil(keyExpiry, Date.now()) <= 30
    ).length;
  });
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton as="a" href="#today" aria-label="Hangar, home">
              <span class="bg-primary text-primary-foreground -ml-1 grid size-6 shrink-0 place-items-center rounded-md">
                <Logo class="size-4!" />
              </span>
              <span class="text-base font-semibold">Hangar</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label="Pages">
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <NavItem page="today" badge={groups().length} />
                <NavItem page="machines" badge={expiring()} />
                <ListItem page="files" />
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          <SidebarGroup>
            <SidebarGroupLabel>Installed</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <For
                  each={installedPages.filter(
                    (page) => page !== "other" || others().length > 0
                  )}
                >
                  {(page) => <ListItem page={page} />}
                </For>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </nav>
      </SidebarContent>
      <SidebarFooter>
        <Host />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
};
