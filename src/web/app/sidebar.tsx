import { useAtomValue } from "@effect/atom-solid";
import { useLinkState } from "@solidjs/router";
import { For, Show, createMemo } from "solid-js";

import { daysUntil } from "../../shared/domain.ts";
import { Icon, Logo } from "../components/icons.tsx";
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
} from "../components/ui/sidebar.tsx";
import { connectionAtom } from "../state/connection.ts";
import { isAway } from "../state/entries.ts";
import { networkAtom } from "../state/network.ts";
import {
  groupsAtom,
  overviewAtom,
  pageEntriesAtom,
} from "../state/overview.ts";
import { installedPages, pagePaths, pageTitles } from "../state/pages.ts";
import type { Page } from "../state/pages.ts";
import { latest } from "../state/results.ts";

/** A second way to a page, which the navigation marks already. */
const quietLink =
  "data-active:not-hover:bg-transparent data-active:font-normal";

const NavItem = (props: {
  readonly page: Page;
  readonly badge?: number | undefined;
}) => {
  const sidebar = useSidebar();
  const link = useLinkState(() => pagePaths[props.page]);
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        as="a"
        href={pagePaths[props.page]}
        isActive={link.active()}
        tooltip={pageTitles[props.page]}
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
  return (
    <NavItem
      page={props.page}
      badge={entries().filter((entry) => !isAway(entry)).length}
    />
  );
};

/** The machine, with a dot that says whether edits to files are safe. */
const Host = () => {
  const connection = useAtomValue(() => connectionAtom);
  const overview = useAtomValue(() => overviewAtom);
  const host = createMemo(() => latest(overview())?.host);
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
        <SidebarMenuButton
          as="a"
          href={pagePaths.files}
          tooltip={status().text}
          class={quietLink}
        >
          <span class="grid size-4 shrink-0 place-items-center">
            <span class={["size-2 rounded-full", status().color]} />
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
    const machines = latest(network())?.machines ?? [];
    return machines.filter(
      ({ keyExpiry }) => daysUntil(keyExpiry, Date.now()) <= 30
    ).length;
  });
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              as="a"
              href={pagePaths.today}
              aria-label="Hangar, home"
              class={quietLink}
            >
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
