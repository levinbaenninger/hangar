import { styleText } from "node:util";

import { Argument } from "effect/cli";

export const paint = (style: Parameters<typeof styleText>[0], text: string) =>
  styleText(style, text, { stream: process.stdout });

export const nameArgument = Argument.String("name").pipe(
  Argument.withDescription("The name as `dot` shows it")
);
