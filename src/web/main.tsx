import { render } from "@solidjs/web";

import "./app.css";
import { App } from "./app.tsx";

const dark = matchMedia("(prefers-color-scheme: dark)");
const followSystem = () => {
  document.documentElement.classList.toggle("dark", dark.matches);
};
followSystem();
dark.addEventListener("change", followSystem);

const root = document.querySelector("#root");
if (root) {
  render(() => <App />, root);
}
