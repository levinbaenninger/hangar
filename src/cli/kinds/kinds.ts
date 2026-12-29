import { Context, Effect, Layer } from "effect";

import type { Kind } from "../../shared/domain.ts";
import { makeApp } from "./app.ts";
import type { KindRules } from "./kind.ts";
import { makeMcp } from "./mcp.ts";
import { makeNpm } from "./npm.ts";
import { makePlugin } from "./plugin.ts";
import { makeSkill } from "./skill.ts";
import { makeTool } from "./tool.ts";

/** What is special about each kind of thing. */
export class Kinds extends Context.Service<
  Kinds,
  Readonly<Record<Kind, KindRules>>
>()("hangar/cli/Kinds") {
  static readonly layer = Layer.effect(
    Kinds,
    Effect.all({
      app: makeApp,
      mcp: makeMcp,
      npm: makeNpm,
      plugin: makePlugin,
      skill: makeSkill,
      tool: makeTool,
    })
  );
}
