import { render } from "@solidjs/web";

import "./app.css";
import { App } from "./app.tsx";
import { startTheme } from "./theme.ts";

startTheme();

const root = document.querySelector("#root");
if (root) {
  render(() => <App />, root);
}
