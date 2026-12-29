/**
 * What this browser remembers about the page. Cookies, because local storage is
 * empty again whenever the server gets another port.
 */
export const readSetting = (name: string) =>
  document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith(`${name}=`))
    ?.slice(name.length + 1);

export const writeSetting = (name: string, value: string) => {
  // oxlint-disable-next-line unicorn/no-document-cookie -- the first paint can't wait for cookieStore
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=strict`;
};
