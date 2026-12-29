import { Effect } from "effect";

import type { Item } from "../../shared/domain.ts";
import { Plugins, bundledName } from "../agents/plugins.ts";
import type { BundledSkill } from "../agents/plugins.ts";
import { Skills } from "../agents/skills.ts";
import { Lists } from "../lists/lists.ts";
import { agentsLine } from "../lists/toml.ts";
import { Apps } from "../mac/apps.ts";
import { byName } from "../system/names.ts";
import type { KindRules } from "./kind.ts";

const toItem = (skill: BundledSkill): Item => ({
  about: "",
  homepage: null,
  keep: `Comes with ${skill.plugin}.`,
  kind: "skill",
  name: bundledName(skill),
  note: `Comes with the plugin ${skill.plugin}`,
  only: "",
  origin: skill.plugin,
  profile: null,
  remove: null,
  state: "included",
  title: skill.name,
});

/** Skills of Claude Code and Codex. Their note is the repo they come from. */
export const makeSkill = Effect.gen(function* () {
  const apps = yield* Apps;
  const lists = yield* Lists;
  const plugins = yield* Plugins;
  const skills = yield* Skills;

  return {
    describe: plugins.skills.pipe(
      Effect.map((bundled) => {
        const places = new Map(
          bundled.map((one) => [bundledName(one), [one.folder]])
        );
        return (item) =>
          skills
            .describe(places.get(item.name) ?? skills.folders(item.name))
            .pipe(Effect.map((about) => ({ ...item, about })));
      })
    ),
    find: Effect.gen(function* () {
      const agents = yield* lists.agents;
      const shared = yield* skills.shared;
      const claude = new Set(yield* skills.claude);
      const sources = yield* skills.sources;
      const inPlugin = new Set(
        (yield* plugins.skills).map(({ name, repo }) => `${repo} ${name}`)
      );
      const installed = [...new Set([...shared, ...claude])].filter(
        // Listed for Claude too, so its link has to be there.
        (name) => !(name in agents.skills) || claude.has(name)
      );
      const codexOnly = Object.entries(agents["codex-skills"]).map(
        ([name, source]) =>
          [
            name,
            inPlugin.has(`${source} ${name}`)
              ? `${source}, for Codex. Claude Code has the plugin.`
              : `${source}, Codex only`,
          ] as const
      );
      return {
        installed: Object.fromEntries(
          installed.map((name) => [name, sources[name] ?? ""])
        ),
        wanted: { ...agents.skills, ...Object.fromEntries(codexOnly) },
      };
    }),
    keepLine: (name) =>
      skills.sources.pipe(
        Effect.map(({ [name]: source = "" }) =>
          source === ""
            ? "Another app installed this skill, so only that app can bring it back."
            : agentsLine("skills", name, source)
        )
      ),
    present: Effect.all([skills.shared, skills.claude]).pipe(
      Effect.map((names) => names.flat())
    ),
    relate: Effect.fnUntraced(function* (installed) {
      const agents = yield* lists.agents;
      const titles = new Map(
        [...(yield* apps.installed).keys()].map((name) => {
          const title = name.replace(/\.app$/iu, "");
          return [title.toLowerCase(), title];
        })
      );
      const own = yield* skills.own;
      const hosts = Object.entries(installed).flatMap(([name, source]) => {
        const host = own.has(name) ? "your dotfiles" : titles.get(name);
        return source !== "" || host === undefined
          ? []
          : [[name, host] as const];
      });
      const origins = {
        ...installed,
        ...agents["codex-skills"],
        ...agents.skills,
      };
      return {
        // Those of plugins, unless they are listed on their own too.
        extras: (yield* plugins.skills)
          .filter(({ name, repo }) => origins[name] !== repo)
          .map(toItem)
          .toSorted((a, b) => byName(a.title, b.title)),
        hosts: Object.fromEntries(hosts),
        origins,
      };
    }),
    uninstall: (names) =>
      Effect.succeed([
        ["npx", "-y", "skills@latest", "remove", ...names, "--global", "--yes"],
      ]),
  } satisfies KindRules;
});
