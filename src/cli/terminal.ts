import { styleText } from "node:util";

import { Console, Effect, Ref } from "effect";

import { kindTitles } from "../shared/domain.ts";
import type { ItemKey, ItemState, Section } from "../shared/domain.ts";
import { DotError } from "../shared/rpc.ts";
import { Inventory, shortName } from "./inventory.ts";
import { Lists } from "./lists.ts";
import { Setup } from "./setup.ts";
import { Shell, describe } from "./shell.ts";
import type { Unreadable } from "./shell.ts";
import { Sync } from "./sync.ts";

type Style = Parameters<typeof styleText>[0];
const paint = (style: Style, text: string) =>
  styleText(style, text, { stream: process.stdout });

const withState = (section: Section, state: ItemState) =>
  section.items.filter((item) => item.state === state);

const summary = (section: Section) => {
  const title = kindTitles[section.kind].padEnd(20);
  if (section.error !== null) {
    return `  ${paint("red", "?")} ${title}could not check (${section.error})`;
  }
  const missing = withState(section, "missing").length;
  const unlisted = withState(section, "unlisted").length;
  const parts = [`${withState(section, "listed").length} installed`];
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

export const show = Effect.gen(function* () {
  const inventory = yield* Inventory;
  const lists = yield* Lists;
  const sync = yield* Sync;
  const [sections, problems, files] = yield* Effect.all(
    [inventory.sections, sync.problems, lists.trackedFiles],
    { concurrency: "unbounded" }
  );
  const about =
    problems.length > 0
      ? problems.map((problem) => paint("red", `  ✗ Files: ${problem}`))
      : [
          `  ${paint("green", "✓")} ${"Files".padEnd(20)}${files.length} tracked, edits are saved and pushed`,
        ];
  yield* Console.log(
    [
      "",
      ...about,
      ...sections.map(summary),
      ...listed("Missing", "dot apply", sections, "missing"),
      ...listed(
        "Not on the list",
        "dot add NAME, dot ignore NAME, or uninstall it",
        sections,
        "unlisted"
      ),
      "",
      `  ${paint("dim", "dot open shows everything. dot --help lists the commands.")}`,
      "",
    ].join("\n")
  );
});

/** Every undecided item with this name: Hex is both an app and a skill. */
const undecided = Effect.fnUntraced(function* (name: string) {
  const inventory = yield* Inventory;
  const sections = yield* inventory.sections;
  const found: ItemKey[] = sections
    .flatMap((section) => withState(section, "unlisted"))
    .filter((item) => item.name === name || shortName(item.name) === name);
  if (found.length === 0) {
    return yield* new DotError({
      message: `nothing called '${name}' is installed and off the list. Run \`dot\` to see what is.`,
    });
  }
  return found;
});

export const add = Effect.fn("add")(function* (name: string) {
  const inventory = yield* Inventory;
  for (const item of yield* undecided(name)) {
    yield* inventory.keep(item).pipe(
      Effect.flatMap((line) =>
        Console.log(`${item.name}: added to ${line.file}`)
      ),
      Effect.catchTag("DotError", (error) => Console.log(error.message))
    );
  }
});

export const ignore = Effect.fn("ignore")(function* (name: string) {
  const inventory = yield* Inventory;
  // One line covers every item with that name.
  const names = new Set((yield* undecided(name)).map((item) => item.name));
  for (const item of (yield* undecided(name)).filter(({ name: found }) =>
    names.delete(found)
  )) {
    yield* inventory.ignore(item);
    yield* Console.log(`${item.name}: ignored from now on`);
  }
});

const attached = (
  steps: (
    run: Parameters<Setup["Service"]["apply"]>[0]
  ) => Effect.Effect<void, Unreadable>
) =>
  Effect.gen(function* () {
    const shell = yield* Shell;
    const failed = yield* Ref.make<readonly string[]>([]);
    yield* steps(
      Effect.fnUntraced(function* (...command) {
        yield* Console.log(paint("dim", `$ ${describe(command)}`));
        const worked = yield* shell.attached(...command);
        if (!worked) {
          yield* Ref.update(failed, (all) => [
            ...all,
            describe(command).slice(0, 120),
          ]);
        }
        return worked;
      })
    );
    const failures = yield* Ref.get(failed);
    if (failures.length > 0) {
      return yield* new DotError({
        message: `these steps failed:\n${failures.map((step) => `  ${step}`).join("\n")}`,
      });
    }
    yield* Console.log("\nDone.");
  });

export const apply = Setup.use((setup) => attached(setup.apply));
export const update = Setup.use((setup) => attached(setup.update));

export const mise = Effect.fn("mise")(function* (...args: string[]) {
  const shell = yield* Shell;
  yield* shell.attached("mise", "dot", ...args);
});

/** For .zshrc: silent unless edits are not being saved or pushed. */
export const warn = Effect.gen(function* () {
  const sync = yield* Sync;
  for (const problem of yield* sync.problems) {
    yield* Console.log(paint("yellow", `⚠ dotfiles: ${problem}`));
  }
});
