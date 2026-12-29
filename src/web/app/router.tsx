import { createRouter } from "@solidjs/router";

import { ListPage } from "../list/list-page.tsx";
import { MachinesPage } from "../machines/machines-page.tsx";
import { pagePaths } from "../state/state.ts";
import type { Page } from "../state/state.ts";
import { TodayPage } from "../today/today-page.tsx";
import { NotFoundPage } from "./not-found-page.tsx";

declare module "@solidjs/router" {
  interface RouteInfo {
    page?: Page;
  }
}

const list = (page: Exclude<Page, "machines" | "today">) => ({
  component: () => <ListPage page={page} />,
  info: { page },
  path: pagePaths[page],
});

export const Router = createRouter({
  routes: [
    { component: TodayPage, info: { page: "today" }, path: pagePaths.today },
    {
      component: MachinesPage,
      info: { page: "machines" },
      path: pagePaths.machines,
    },
    list("files"),
    list("app"),
    list("tool"),
    list("skill"),
    list("plugin"),
    list("mcp"),
    list("npm"),
    list("other"),
    { component: NotFoundPage, path: "*missing" },
  ],
});
