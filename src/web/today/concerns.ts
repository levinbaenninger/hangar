import { kindTitles } from "../../shared/domain.ts";
import type { Item, NetworkOverview, Overview } from "../../shared/domain.ts";
import { dayAndFullMonth } from "../format.ts";
import { expiresSoon } from "../machines/peers.ts";
import type { Page } from "../state/pages.ts";

/** Something that breaks, or soon will, unless the user does something. */
export interface Concern {
  readonly id: string;
  readonly page: Page;
  readonly title: string;
  readonly about?: string;
  readonly action?: "install" | "machines";
}

const missingConcern = (missing: readonly Item[]): Concern => ({
  about: missing.map(({ title }) => title).join(", "),
  action: "install",
  id: "missing",
  page: "tool",
  title: `${missing.length} missing on this machine`,
});

/** Everything on this machine that needs the user. */
export const toConcerns = (known: {
  /** Why edits are not being saved or pushed. */
  readonly syncProblems: readonly string[];
  readonly missing: readonly Item[];
  readonly network: NetworkOverview | undefined;
  readonly overview: Overview | undefined;
  readonly now: number;
}): readonly Concern[] => {
  const { missing, now, syncProblems } = known;
  const { machines = [], error: networkError = null } = known.network ?? {};
  const { sections = [] } = known.overview ?? {};
  return [
    ...syncProblems.map((problem): Concern => ({
      about: problem,
      id: problem,
      page: "files",
      title: "Files are not synced",
    })),
    ...(missing.length === 0 ? [] : [missingConcern(missing)]),
    ...(networkError === null
      ? []
      : [
          {
            id: "tailscale",
            page: "machines",
            title: networkError,
          } satisfies Concern,
        ]),
    ...machines
      .filter((peer) => expiresSoon(peer, now))
      .map(({ isSelf, keyExpiry, name }): Concern => ({
        action: "machines",
        id: `key ${name}`,
        page: "machines",
        title: `${isSelf ? "This machine" : name} leaves Tailscale on ${dayAndFullMonth.format(keyExpiry ?? now)}`,
      })),
    ...sections.flatMap(({ error, kind }): readonly Concern[] =>
      error === null
        ? []
        : [
            {
              about: error,
              id: `section ${kind}`,
              page: kind,
              title: `Could not check: ${kindTitles[kind]}`,
            },
          ]
    ),
  ];
};
