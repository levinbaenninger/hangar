import { render } from "@solidjs/web";

import "./app.css";
import { App } from "./app/app.tsx";
import { startTheme } from "./app/theme.ts";

startTheme();

const root = document.querySelector("#root");
if (root) {
  render(() => <App />, root);
}
