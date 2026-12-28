import { useLocation, useNavigate, useSearchParams } from "@solidjs/router";

import { pageOf, pagePaths } from "./state.ts";
import type { Entry } from "./state.ts";

const isOwn = (state: unknown) =>
  typeof state === "object" && state !== null && "isPanel" in state;

const text = (value: string | readonly string[] | undefined) =>
  typeof value === "string" ? value : "";

/**
 * The side panel is part of the address, so it can be reloaded, linked to, and
 * closed with the back button.
 */
export const usePanel = () => {
  const [search, setSearch] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  return {
    close: () => {
      if (isOwn(location.state)) {
        navigate(-1);
      } else {
        setSearch({ file: undefined, open: undefined }, { replace: true });
      }
    },
    /** The file shown from a folder, or the one to start with. */
    file: () => text(search.file),
    openId: () => text(search.open),
    show: (id: string) => {
      setSearch({ file: undefined, open: id }, { state: { isPanel: true } });
    },
    showFile: (file: string) => {
      setSearch({ file }, { replace: true, state: location.state });
    },
    /** Shows an entry on the page that lists it. */
    visit: (entry: Entry) => {
      const query = new URLSearchParams({ open: entry.id });
      navigate(`${pagePaths[pageOf(entry)]}?${query}`);
    },
  };
};
