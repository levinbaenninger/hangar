import {
  action,
  defineWorkflow,
  manual,
  pullRequest,
  push,
} from "@tanstack-source/ci";

export default defineWorkflow("check", {
  cancelOlderRuns: true,
  on: [push({ branches: ["main"] }), pullRequest(), manual()],
}).job("check", {
  // setup-vp gets Vite+ from GitHub and npm, and Node from nodejs.org.
  egress: ["registry.npmjs.org", "raw.githubusercontent.com", "nodejs.org"],
  size: "small",
  steps: [
    // No `cache: true`: Source keeps the pnpm store between jobs by itself.
    action("voidzero-dev/setup-vp@4cbb64a53e7dfdd97c7d96a8ba859a70b38ed060", {
      with: { "node-version": "lts", "run-install": true },
    }), // v1.23.3
    { name: "Check", run: "vp run check" },
    { name: "Build", run: "vp run build" },
  ],
  timeoutMinutes: 10,
});
