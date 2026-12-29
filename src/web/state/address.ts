import { useLocation, useNavigate, useSearchParams } from "@solidjs/router";

import { matches } from "../../shared/browse.ts";
import { pageOf } from "./entries.ts";
import type { Entry } from "./entries.ts";
import { pagePaths } from "./pages.ts";

const text = (value: string | readonly string[] | undefined) =>
  typeof value === "string" ? value : "";

/** What a page is narrowed down to. It is part of the address. */
export const useFilter = () => {
  const [search, setSearch] = useSearchParams();
  const query = () => text(search.q).trim();
  const only = () => text(search.only);
  return {
    /** The chosen chip, or empty for all. */
    only,
    /** Whether something shows: its chip is chosen, and every word is in it. */
    isShown: (chip: string, ...words: readonly string[]) =>
      (only() === "" || only() === chip) &&
      matches({ origin: "", title: "", words: words.join(" ") }, query()),
    isActive: () => query() !== "" || only() !== "",
    setOnly: (chip: string) => {
      setSearch({ only: chip }, { replace: true });
    },
    setText: (q: string) => {
      setSearch({ q }, { replace: true });
    },
    text: () => text(search.q),
  };
};

/** Whether the panel was opened from the page, so going back closes it. */
const isOwn = (state: unknown) =>
  typeof state === "object" && state !== null && "isPanel" in state;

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
