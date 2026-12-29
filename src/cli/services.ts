import { Layer } from "effect";

import { Skills } from "./agents/skills.ts";
import { Changes } from "./changes.ts";
import { Contents } from "./contents.ts";
import { Casks } from "./homebrew/casks.ts";
import { Inventory } from "./inventory.ts";
import { Lists } from "./lists/lists.ts";
import { Icons } from "./mac/icons.ts";
import { Permission } from "./mac/permission.ts";
import { Network } from "./network/network.ts";
import { Setup } from "./setup.ts";
import { Sync } from "./sync.ts";

/** Everything dot knows and does, on top of a Machine and its Shell. */
export const services = Layer.mergeAll(
  Setup.layer,
  Icons.layer,
  Changes.layer,
  Contents.layer
).pipe(
  Layer.provideMerge(Permission.layer),
  Layer.provideMerge(Layer.mergeAll(Inventory.layer, Network.layer)),
  Layer.provideMerge(
    Layer.mergeAll(Lists.layer, Sync.layer, Skills.layer, Casks.layer)
  )
);
