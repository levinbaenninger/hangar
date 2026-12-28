/** What a list needs to know about one of its rows to group and filter it. */
export interface Row {
  readonly title: string;
  readonly origin: string;
  /** Everything else that can be searched. */
  readonly words: string;
}

/** Every word has to be somewhere, in any order: `matt codex` finds both. */
export const matches = (row: Row, query: string) => {
  const text = `${row.title} ${row.origin} ${row.words}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/u)
    .every((word) => text.includes(word));
};

export interface Block<T> {
  /** Empty for a list without groups. */
  readonly title: string;
  readonly rows: readonly T[];
}

const others = "Other";

/**
 * Rows from the same place stand together. One row makes no group, unless the
 * user wrote its heading. Those come last, and without any group there are no
 * headings at all.
 */
export const toBlocks = <T extends Row>(
  rows: readonly T[],
  /** Groups that come first, in this order. The others follow by name. */
  first: readonly string[] = [],
  /** Whether a heading may stand above a single row. */
  isOwn: (origin: string) => boolean = () => false
): readonly Block<T>[] => {
  const rank = (title: string) =>
    first.includes(title) ? first.indexOf(title) : first.length;
  const byOrigin = Map.groupBy(rows, (row) => row.origin);
  const groups = [...byOrigin]
    .filter(
      ([origin, some]) => origin !== "" && (some.length > 1 || isOwn(origin))
    )
    .toSorted(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, "en"))
    .map(([title, some]): Block<T> => ({ rows: some, title }));
  const grouped = new Set(groups.map(({ title }) => title));
  const rest = rows.filter(({ origin }) => !grouped.has(origin));
  if (rest.length === 0) {
    return groups;
  }
  return [...groups, { rows: rest, title: groups.length === 0 ? "" : others }];
};
