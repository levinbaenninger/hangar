import { styleText } from "node:util";

import { Effect } from "effect";
import { Argument } from "effect/cli";

import { shortName } from "../../shared/domain.ts";
import { Inventory } from "../inventory.ts";

export const paint = (style: Parameters<typeof styleText>[0], text: string) =>
  styleText(style, text, { stream: process.stdout });

export const nameArgument = Argument.String("name").pipe(
  Argument.withDescription("The name as `hangar` shows it")
);

/** Everything with this name, or short name: Hex is both an app and a skill. */
export const itemsCalled = (name: string) =>
  Inventory.use((inventory) => inventory.items).pipe(
    Effect.map((items) =>
      items.filter(
        (item) => item.name === name || shortName(item.name) === name
      )
    )
  );
