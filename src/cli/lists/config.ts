import { Effect, Schema } from "effect";

/** The part of mise's config.toml that says which files it tracks. */
export const ConfigToml = Schema.Struct({
  dotfiles: Schema.Record(
    Schema.String,
    Schema.Union([
      Schema.Struct({
        mode: Schema.optionalKey(Schema.String),
        variants: Schema.optionalKey(
          Schema.Array(Schema.Struct({ os: Schema.optionalKey(Schema.String) }))
        ),
      }),
      Schema.String,
    ])
  ).pipe(Schema.withDecodingDefaultKey(Effect.succeed({}))),
});

export interface TrackedPath {
  /** Which machines have it, such as "Mac only". Empty when this one does. */
  readonly only: string;
  /** The heading it stands under. */
  readonly origin: string;
  /** As it is written there, such as `~/.zshrc`. */
  readonly path: string;
}

/** The comment above a block of paths -> what they are. */
export const configHeadings = (text: string) => {
  const headings = new Map<string, string>();
  let heading = "";
  for (const line of text.split("\n")) {
    const path = /^"(?<path>~\/[^"]+)"\s*=/u.exec(line)?.groups?.path;
    if (path !== undefined) {
      headings.set(path, heading);
    } else if (line.startsWith("#") && heading === "") {
      heading = line.replace(/^#+\s*/u, "").replace(/\s*[.(:].*$/u, "");
    } else if (line === "") {
      heading = "";
    }
  }
  return headings;
};

const systems: Readonly<Record<string, string>> = {
  linux: "Linux",
  macos: "Mac",
};

/** The files mise tracks. `text` is what `config` was read from. */
export const trackedPaths = (
  text: string,
  { dotfiles }: typeof ConfigToml.Type,
  system: "linux" | "macos"
): readonly TrackedPath[] => {
  const headings = configHeadings(text);
  return Object.keys(dotfiles)
    .toSorted()
    .flatMap((path) => {
      const entry = dotfiles[path];
      if (typeof entry !== "object" || entry.mode !== "track") {
        return [];
      }
      const wanted = (entry.variants ?? []).flatMap(({ os }) => os ?? []);
      const isForAll = wanted.length === 0 || wanted.includes(system);
      const names = wanted.map((os) => systems[os] ?? os).join(", ");
      return [
        {
          only: isForAll ? "" : `${names} only`,
          origin: headings.get(path) ?? "",
          path,
        },
      ];
    });
};
