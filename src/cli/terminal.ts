import { styleText } from "node:util";

import { Clock, Console, Effect, Option, Ref, Result, Schema } from "effect";

import { Profile, daysUntil, kindTitles, shortName } from "../shared/domain.ts";
import type {
  ItemKey,
  ItemState,
  Kind,
  NetworkOverview,
  Overview,
  Protocol,
  Section,
  TrackedFile,
} from "../shared/domain.ts";
import { DotError } from "../shared/rpc.ts";
import { Changes } from "./changes.ts";
import { Inventory } from "./inventory.ts";
import { Lists } from "./lists/lists.ts";
import { Network } from "./network/network.ts";
import { Setup } from "./setup.ts";
import { Sync } from "./sync.ts";
import { Shell, describe } from "./system/shell.ts";
import type { Run } from "./system/tasks.ts";
import type { Unreadable } from "./system/unreadable.ts";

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
  const [sections, problems, files, others, machines] = yield* Effect.all(
    [
      inventory.sections,
      sync.problems,
      lists.trackedFiles,
      lists.fileLimits,
      Effect.result(network.overview),
    ],
    { concurrency: "unbounded" }
  );
  const about =
    problems.length > 0
      ? problems.map((problem) => paint("red", `  ✗ Files: ${problem}`))
      : [
          `  ${paint("green", "✓")} ${"Files".padEnd(20)}${files.filter((path) => !others.has(path)).length} tracked, edits are saved and pushed`,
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
        "dot apply, or dot remove NAME",
        sections,
        "missing"
      ),
      ...listed(
        "Not on the list",
        "dot add NAME, dot ignore NAME or dot remove NAME",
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

export const assign = Effect.fn("assign")(function* (
  names: readonly string[],
  to: string
) {
  const lists = yield* Lists;
  const isValid: boolean = to === "all" || Schema.is(Profile)(to);
  if (!isValid) {
    return yield* new DotError({
      message: `'${to}' is no name for a profile. Use lower case, like work.`,
    });
  }
  // The whole Brewfile, also what is for other machines only.
  const entries = yield* lists.headings;
  const found = names.map((name) => ({
    kinds: (
      [
        ["app", "cask"],
        ["tool", "brew"],
      ] as const
    ).flatMap(([kind, type]) =>
      entries.has(`${type} ${shortName(name)}`) ? [kind] : []
    ),
    name,
  }));
  const unclear = found.find(({ kinds }) => kinds.length !== 1);
  if (unclear) {
    return yield* new DotError({
      message:
        unclear.kinds.length === 0
          ? `no app or tool called '${unclear.name}' is in the Brewfile.`
          : `'${unclear.name}' is both an app and a tool. Edit the Brewfile instead.`,
    });
  }
  for (const { kinds, name } of found) {
    for (const kind of kinds) {
      yield* lists.assign(kind, name, to === "all" ? null : to);
    }
    yield* Console.log(`${name}: for ${to === "all" ? "every machine" : to}`);
  }
});

export const profile = Effect.fn("profile")(function* (
  profiles: readonly string[]
) {
  const lists = yield* Lists;
  if (profiles.length > 0) {
    yield* lists.useProfiles([...new Set(profiles)]);
  }
  const here = yield* lists.profiles;
  yield* Console.log(
    here.length > 0
      ? `This machine is for: ${here.join(", ")}`
      : "This machine has no profile. Set one with: dot profile private"
  );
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

const attached = <E>(steps: (run: Run) => Effect.Effect<void, E>) =>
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

export const listable = [
  "app",
  "tool",
  "skill",
  "plugin",
  "mcp",
  "npm",
  "file",
  "other",
] as const;

const fileState = (type: TrackedFile["type"], only: string) => {
  if (only !== "") {
    return "away";
  }
  return type === "absent" ? "missing" : "listed";
};

/** One flat list, so programs can filter it without knowing the pages. */
const toList = ({ files, otherApps, sections }: Overview) => [
  ...sections.flatMap((section) =>
    section.items.map(
      ({
        about,
        homepage,
        kind,
        name,
        note,
        only,
        origin,
        profile: wantedBy,
        state,
        title,
      }) => ({
        about,
        homepage,
        kind,
        name,
        note,
        only,
        origin,
        profile: wantedBy,
        state,
        title,
      })
    )
  ),
  ...files.map(({ changedAt, only, origin, path, type }) => ({
    changedAt: changedAt === null ? null : new Date(changedAt).toISOString(),
    kind: "file" as const,
    name: path,
    only,
    origin,
    state: fileState(type, only),
    type,
  })),
  ...otherApps.map(({ cask, isFromStore, name }) => ({
    homebrew: cask?.name ?? null,
    hurdle: cask?.hurdle ?? null,
    isFromStore,
    kind: "other" as const,
    name,
    state: "unmanaged",
  })),
];

export const list = Effect.fn("list")(function* (options: {
  readonly json: boolean;
  readonly kind: Option.Option<(typeof listable)[number]>;
}) {
  const inventory = yield* Inventory;
  const overview = yield* inventory.overview;
  const isWanted = (kind: string) =>
    Option.match(options.kind, {
      onNone: () => true,
      onSome: (one) => one === kind,
    });
  const entries = toList(overview).filter(({ kind }) => isWanted(kind));
  const failed = overview.sections.filter(
    ({ error, kind }) => error !== null && isWanted(kind)
  );
  for (const { error, kind } of failed) {
    yield* Console.error(`dot: could not check ${kindTitles[kind]}: ${error}`);
  }
  yield* Console.log(
    options.json
      ? JSON.stringify(entries, null, 2)
      : entries
          .map(({ kind, name, state }) =>
            [kind.padEnd(7), state.padEnd(10), name].join(" ")
          )
          .join("\n")
  );
});

export const move = Effect.fn("move")(function* (name: string) {
  const changes = yield* Changes;
  yield* attached((run) => changes.move([name], run));
});

export const remove = Effect.fn("remove")(function* (
  name: string,
  only: Option.Option<Kind>
) {
  const changes = yield* Changes;
  const inventory = yield* Inventory;
  const found = (yield* inventory.sections)
    .flatMap((section) => section.items)
    .filter((item) => item.name === name || shortName(item.name) === name)
    .filter((item) => Option.getOrElse(only, () => item.kind) === item.kind);
  const removable = found.filter((item) => item.remove !== null);
  if (removable.length !== 1) {
    const kinds = removable.map((item) => item.kind).join(" or ");
    return yield* new DotError({
      message:
        removable.length === 0
          ? `nothing called '${name}' can be removed.`
          : `'${name}' is in several lists. Say which with --kind ${kinds}.`,
    });
  }
  yield* attached((run) => changes.remove(removable, run));
});

export const mise = Effect.fn("mise")(function* (...args: string[]) {
  const shell = yield* Shell;
  yield* shell.attached("mise", "dot", ...args);
});

export const share = Effect.fn("share")(function* (
  port: number,
  protocol: Protocol
) {
  const network = yield* Network;
  const url = yield* network.share(port, protocol);
  yield* Console.log(
    `${url}\nYour other machines can open this now, also after a restart. Stop with: dot unshare ${port}`
  );
});

export const renew = Network.use((network) => network.renew).pipe(
  Effect.andThen(Console.log("Renewed."))
);

export const unshare = Effect.fn("unshare")(function* (port: number) {
  const network = yield* Network;
  yield* network.stopSharing(port);
  yield* Console.log(`Port ${port} is no longer shared.`);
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
