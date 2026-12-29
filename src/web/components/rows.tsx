import type { JSX } from "@solidjs/web";

/** The rows of a list. They reach a little beyond the text above them. */
export const Rows = (props: { readonly children: JSX.Element }) => (
  <ul class="-mx-2.5 grid grid-cols-[minmax(0,1fr)]">{props.children}</ul>
);

/** Every row that can be reached with the arrow keys, from top to bottom. */
export const pageRows = () => [
  ...document.querySelectorAll<HTMLElement>("[data-row]"),
];
