/** `3 Feb` */
export const dayAndMonth = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});
/** `3 February` */
export const dayAndFullMonth = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
});
/** `3 Feb 2026` */
export const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });
/** `3 Feb 2026, 14:05` */
export const dateAndTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
});

/** `example.com/docs` for `https://example.com/docs`. */
export const withoutScheme = (url: string) => url.replace(/^https?:\/\//u, "");

/** `example.com` for `https://www.example.com/docs`. */
export const hostOf = (url: string) =>
  url.replace(/^https?:\/\/(?:www\.)?/u, "").replace(/\/.*$/u, "");

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** A name or path as one word for a shell, whatever is in it. */
export const quoted = (text: string) => {
  // The shell only knows the home folder by a ~ that is not in quotes.
  const [, home = "", rest = ""] =
    /^(?<home>~\/)?(?<rest>.*)$/su.exec(text) ?? [];
  const isPlain = /^[\w@./+-]+$/u.test(rest);
  return isPlain ? text : `${home}'${rest.replaceAll("'", String.raw`'\''`)}'`;
};
