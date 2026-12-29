import { useAtomSet } from "@effect/atom-solid";
import { Title } from "@solidjs/meta";
import { useRouteMatches } from "@solidjs/router";
import { Show, createMemo } from "solid-js";

import { IconButton } from "../components/icon-button.tsx";
import { Icon } from "../components/icons.tsx";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "../components/ui/breadcrumb.tsx";
import { Button } from "../components/ui/button.tsx";
import { Kbd } from "../components/ui/kbd.tsx";
import { SidebarTrigger } from "../components/ui/sidebar.tsx";
import { paletteOpenAtom } from "../palette/palette.tsx";
import { installedPages, pageTitles } from "../state/pages.ts";
import { useRefresh } from "../state/refresh.ts";
import { isDark, setTheme } from "./theme.ts";

const Crumbs = () => {
  const matches = useRouteMatches();
  const page = createMemo(() => matches().at(-1)?.route.info?.page);
  const title = () => {
    const now = page();
    return now === undefined ? "No such page" : pageTitles[now];
  };
  return (
    <Breadcrumb class="min-w-0">
      <Title>{`${title()} · Hangar`}</Title>
      <BreadcrumbList class="flex-nowrap">
        <Show when={installedPages.some((one) => one === page())}>
          <BreadcrumbItem class="max-sm:hidden">Installed</BreadcrumbItem>
          <BreadcrumbSeparator class="max-sm:hidden" />
        </Show>
        <BreadcrumbItem class="min-w-0">
          <BreadcrumbPage class="truncate font-medium">
            {title()}
          </BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
};

export const TopBar = () => {
  const openPalette = useAtomSet(() => paletteOpenAtom);
  const { isBusy, refresh } = useRefresh();
  return (
    <header class="bg-background sticky top-0 z-10 flex h-12 items-center gap-2 border-b px-3">
      <SidebarTrigger class="text-muted-foreground" title="Sidebar (⌘B)" />
      <Crumbs />
      <div class="ml-auto flex items-center gap-1">
        <Button
          variant="outline"
          size="sm"
          class="text-muted-foreground mr-1 justify-between font-normal sm:w-52"
          aria-label="Search and actions"
          onClick={() => {
            openPalette(true);
          }}
        >
          <span class="flex items-center gap-1.5">
            <Icon name="search" />
            <span class="max-sm:hidden">Search</span>
          </span>
          <Kbd class="max-sm:hidden">⌘K</Kbd>
        </Button>
        <IconButton
          icon="refresh"
          label={isBusy() ? "Checking" : "Check again"}
          disabled={isBusy()}
          iconClass={isBusy() ? "motion-safe:animate-spin" : ""}
          onClick={refresh}
        />
        <IconButton
          icon={isDark() ? "sun" : "moon"}
          label={isDark() ? "Light theme" : "Dark theme"}
          onClick={() => {
            setTheme(isDark() ? "light" : "dark");
          }}
        />
      </div>
    </header>
  );
};
