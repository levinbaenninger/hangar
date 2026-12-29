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
