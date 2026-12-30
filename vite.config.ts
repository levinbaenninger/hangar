import { recommended as effect } from "@effect/tsgo/oxlint-presets";
import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import ultraciteFmt from "ultracite/oxfmt";
import core from "ultracite/oxlint/core";
import ultraciteSolid from "ultracite/oxlint/solid";
import vitest from "ultracite/oxlint/vitest";
import { viteSingleFile } from "vite-plugin-singlefile";
import { defineConfig } from "vite-plus";

// Copied in by solidui-cli. Left as they are, so updates stay easy to compare.
const copied = [
  "src/web/components/ui/**",
  "src/web/hooks/**",
  "src/web/lib/**",
  "src/web/solid-ui.css",
];

export default defineConfig({
  lint: {
    env: core.env,
    extends: [core, ultraciteSolid, vitest, effect],
    ignorePatterns: [
      ...(core.ignorePatterns ?? []),
      ...copied,
      // They import @tanstack-source/ci, which only Source has. `src ci plan` checks them.
      ".source/**",
    ],
    options: { typeAware: true, typeCheck: true },
    overrides: [
      {
        files: ["**/*.test.ts"],
        plugins: ["vitest"],
        // The rule does not know that it.effect starts a test.
        rules: { "vitest/no-standalone-expect": "off" },
      },
    ],
    rules: {
      // Effect programs are generators without a name of their own.
      "func-names": "off",
      // A schema and its type share a name on purpose.
      "no-redeclare": "off",
      // RPC, atoms, the CLI and HTTP are all marked unstable in Effect 4.
      "effecttsgo/unstable-api-usage": "off",
      // Steps of a setup, and edits of one file, have to run in order.
      "no-await-in-loop": "off",
      // These three mistake Effect's own functions for other APIs: errors are
      // declared by calling Schema.TaggedError, and Effect.filter is no array method.
      "promise/prefer-await-to-callbacks": "off",
      "unicorn/no-array-method-this-argument": "off",
      "unicorn/throw-new-error": "off",
      // An error class sits next to the service or calls that fail with it.
      "max-classes-per-file": "off",
      // Effect asks for `return yield*` when failing, also where nothing else returns.
      "typescript/consistent-return": "off",
    },
  },
  fmt: {
    ...ultraciteFmt,
    ignorePatterns: [...(ultraciteFmt.ignorePatterns ?? []), ...copied],
  },
  resolve: { tsconfigPaths: true },
  plugins: [solid(), tailwindcss(), viteSingleFile()],
  root: "src/web",
  build: {
    emptyOutDir: false,
    outDir: "../../dist",
    rolldownOptions: { input: "src/web/hangar.html" },
  },
  test: { dir: "test", environment: "node", root: "." },
  pack: {
    clean: false,
    deps: { alwaysBundle: [/./u] },
    entry: { hangar: "src/cli/main.ts" },
    format: "esm",
    minify: true,
    outDir: "dist",
    platform: "node",
  },
});
