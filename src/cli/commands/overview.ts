import { Clock, Console, Effect, Result } from "effect";

import { daysUntil, kindTitles } from "../../shared/domain.ts";
import type {
  ItemState,
  NetworkOverview,
  Section,
} from "../../shared/domain.ts";
import { Inventory } from "../inventory.ts";
import { Lists } from "../lists/lists.ts";
import { Network } from "../network/network.ts";
import { Sync } from "../sync.ts";
import type { Unreadable } from "../system/unreadable.ts";
import { paint } from "./common.ts";

const withState = (section: Section, state: ItemState) =>
  section.items.filter((item) => item.state === state);

const summary = (section: Section) => {
  const title = kindTitles[section.kind].padEnd(20);
  if (section.error !== null) {
    return `  ${paint("red", "?")} ${title}could not check (${section.error})`;
  }
  const missing = withState(section, "missing").length;
  const unlisted = withState(section, "unlisted").length;
  const installed = withState(section, "listed").length + unlisted;
  const parts = [`${installed} installed`];
  if (missing > 0) {
    parts.push(paint("red", `${missing} missing`));
  }
  if (unlisted > 0) {
    parts.push(paint("yellow", `${unlisted} not on the list`));
  }
  const mark =
    missing + unlisted === 0 ? paint("green", "✓") : paint("yellow", "•");
  return `  ${mark} ${title}${parts.join(", ")}`;
};

const listed = (
  heading: string,
  hint: string,
  sections: readonly Section[],
  state: ItemState
) => {
  const lines = sections.flatMap((section) => {
    const names = withState(section, state).map((item) => item.name);
    return names.length > 0
      ? [`    ${kindTitles[section.kind]}: ${names.join(", ")}`]
      : [];
  });
  return lines.length > 0
    ? ["", `  ${paint("bold", heading)}  ${paint("dim", hint)}`, ...lines]
    : [];
};

const machineSummary = (
  result: Result.Result<NetworkOverview, Unreadable>,
  now: number
) => {
  const title = "Machines".padEnd(20);
  if (Result.isFailure(result)) {
    return `  ${paint("yellow", "•")} ${title}${result.failure.message}`;
  }
  const { machines, shares } = result.success;
  const soon = machines
    .map(({ keyExpiry, name }) => ({ days: daysUntil(keyExpiry, now), name }))
    .filter(({ days }) => days <= 30)
    .map(({ days, name }) =>
      paint("yellow", `${name} drops off Tailscale in ${days} days`)
    );
  const online = machines.filter((machine) => machine.online).length;
  const parts = [
    `${online} of ${machines.length} online`,
    `${shares.length} shared ${shares.length === 1 ? "port" : "ports"}`,
    ...soon,
  ];
  const mark = soon.length === 0 ? paint("green", "✓") : paint("yellow", "•");
  return `  ${mark} ${title}${parts.join(", ")}`;
};

export const show = Effect.gen(function* () {
  const inventory = yield* Inventory;
  const lists = yield* Lists;
  const network = yield* Network;
  const sync = yield* Sync;
  const [sections, problems, files, machines] = yield* Effect.all(
    [
      inventory.sections,
      sync.problems,
      lists.trackedFiles,
      Effect.result(network.overview),
    ],
    { concurrency: "unbounded" }
  );
  const tracked = files.filter(({ only }) => only === "").length;
  const about =
    problems.length > 0
      ? problems.map((problem) => paint("red", `  ✗ Files: ${problem}`))
      : [
          `  ${paint("green", "✓")} ${"Files".padEnd(20)}${tracked} tracked${tracked > 0 ? ", edits are saved and pushed" : ""}`,
        ];
  const now = yield* Clock.currentTimeMillis;
  yield* Console.log(
    [
      "",
      ...about,
      ...sections.map(summary),
      machineSummary(machines, now),
      ...listed(
        "Missing",
        "hangar apply, or hangar remove NAME",
        sections,
        "missing"
      ),
      ...listed(
        "Not on the list",
        "hangar add NAME, hangar ignore NAME or hangar remove NAME",
        sections,
        "unlisted"
      ),
      "",
      `  ${paint("dim", "hangar open shows everything. hangar --help lists the commands.")}`,
      "",
    ].join("\n")
  );
});

/** For .zshrc: silent unless something is wrong or about to be. */
export const warn = Effect.gen(function* () {
  const network = yield* Network;
  const sync = yield* Sync;
  const [problems, expiring] = yield* Effect.all(
    [sync.problems, network.expiring],
    { concurrency: "unbounded" }
  );
  for (const problem of problems) {
    yield* Console.log(paint("yellow", `⚠ dotfiles: ${problem}`));
  }
  for (const problem of expiring) {
    yield* Console.log(paint("yellow", `⚠ tailscale: ${problem}`));
  }
});
