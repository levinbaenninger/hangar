/** Sorts names the way people read them. */
export const byName = (a: string, b: string) =>
  a.toLowerCase().localeCompare(b.toLowerCase(), "en");
