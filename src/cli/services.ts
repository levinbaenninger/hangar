import { Layer } from "effect";

import { Plugins } from "./agents/plugins.ts";
import { Skills } from "./agents/skills.ts";
import { Changes } from "./changes.ts";
import { Contents } from "./contents.ts";
import { Homebrew } from "./homebrew/homebrew.ts";
import { Inventory } from "./inventory.ts";
import { Kinds } from "./kinds/kinds.ts";
import { Lists } from "./lists/lists.ts";
import { Apps } from "./mac/apps.ts";
import { Icons } from "./mac/icons.ts";
import { Permission } from "./mac/permission.ts";
import { Network } from "./network/network.ts";
import { Setup } from "./setup.ts";
import { Sync } from "./sync.ts";

/** All that Hangar knows and does. Each layer builds on the ones below it. */
export const services = Layer.mergeAll(
  Changes.layer,
  Contents.layer,
  Icons.layer,
  Setup.layer
).pipe(
  Layer.provideMerge(
    Layer.mergeAll(Inventory.layer, Network.layer, Permission.layer)
  ),
  Layer.provideMerge(Kinds.layer),
  Layer.provideMerge(Apps.layer),
  Layer.provideMerge(
    Layer.mergeAll(Homebrew.layer, Plugins.layer, Skills.layer, Sync.layer)
  ),
  Layer.provideMerge(Lists.layer)
);
