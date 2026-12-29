import { createSignal } from "solid-js";

import { SidebarInset, SidebarProvider } from "../components/ui/sidebar.tsx";
import { Toaster } from "../components/ui/toast.tsx";
import { EntryDetail } from "../detail/entry-detail.tsx";
import { Palette } from "../palette/palette.tsx";
import { TaskDialog } from "../tasks/task-dialog.tsx";
import { Content } from "./content.tsx";
import { Router } from "./router.tsx";
import { readSetting, writeSetting } from "./settings.ts";
import { AppSidebar } from "./sidebar.tsx";
import { TopBar } from "./top-bar.tsx";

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
