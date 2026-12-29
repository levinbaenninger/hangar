import { Context, Effect, FileSystem, Layer, Path } from "effect";

import type { Contents as FileContents, Readable } from "../shared/domain.ts";
import { HangarError } from "../shared/rpc.ts";
import { makeDefinitions } from "./agents/definitions.ts";
import { Plugins, bundledName } from "./agents/plugins.ts";
import { Skills } from "./agents/skills.ts";
import { Lists } from "./lists/lists.ts";
import { isThere } from "./system/files.ts";
import { Machine } from "./system/machine.ts";
import type { Unreadable } from "./system/unreadable.ts";

const maxBytes = 300_000;
const maxFiles = 400;
const skipped = new Set([".git", "node_modules", ".DS_Store"]);
/** What to show first in a folder. */
const entrances = ["SKILL.md", "README.md", "init.lua", "config.toml"];

/** Reads tracked files, skills, plugins and MCP servers, and nothing else. */
export class Contents extends Context.Service<
  Contents,
  {
    readonly read: (
      target: Readable
    ) => Effect.Effect<FileContents, HangarError | Unreadable>;
  }
>()("hangar/cli/Contents") {
  static readonly layer = Layer.effect(
    Contents,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const lists = yield* Lists;
      const machine = yield* Machine;
      const plugins = yield* Plugins;
      const skills = yield* Skills;
      const definitionsOf = yield* makeDefinitions;

      /** The page only gives a name. Where that is gets decided here. */
      const candidates = Effect.fnUntraced(function* ({
        name,
        type,
      }: Omit<Readable, "type"> & {
        readonly type: Exclude<Readable["type"], "mcp">;
      }) {
        switch (type) {
          case "file": {
            const tracked = yield* lists.trackedFiles;
            return tracked.some((one) => one.path === name)
              ? [machine.at(name)]
              : [];
          }
          case "plugin": {
            const folder = (yield* plugins.folders)[name];
            return folder === undefined ? [] : [folder];
          }
          case "skill": {
            const bundled = (yield* plugins.skills).find(
              (skill) => bundledName(skill) === name
            );
            if (bundled) {
              return [bundled.folder];
            }
            const names = [
              ...(yield* skills.shared),
              ...(yield* skills.claude),
            ];
            return names.includes(name) ? skills.folders(name) : [];
          }
          default: {
            return type satisfies never;
          }
        }
      });

      const listFiles = (
        root: string,
        folder = ""
      ): Effect.Effect<readonly string[]> =>
        fs.readDirectoryEntries(path.join(root, folder)).pipe(
          Effect.orElseSucceed(() => []),
          Effect.flatMap((entries) =>
            Effect.forEach(
              entries
                .filter(({ name }) => !skipped.has(name))
                .toSorted((a, b) => a.name.localeCompare(b.name, "en")),
              ({ name, type }) => {
                const inner = path.join(folder, name);
                if (type === "Directory") {
                  return listFiles(root, inner);
                }
                return Effect.succeed(type === "File" ? [inner] : []);
              }
            )
          ),
          Effect.map((found) => found.flat())
        );

      const textOf = Effect.fnUntraced(function* (file: string) {
        const { size } = yield* fs.stat(file);
        if (size > maxBytes) {
          return null;
        }
        const text = yield* fs.readFileString(file);
        return text.includes("\0") ? null : text;
      });

      /** Only the part about this server: the rest of these files is private. */
      const readServer = Effect.fnUntraced(function* ({
        name,
        path: chosen,
      }: Readable) {
        const found = yield* definitionsOf(name);
        const files = [...found.keys()];
        const file = chosen === "" ? (files[0] ?? "") : chosen;
        const text = found.get(file);
        return text === undefined
          ? undefined
          : ({
              files,
              location: file,
              path: file,
              text,
            } satisfies FileContents);
      });

      const read = Effect.fn("Contents.read")(
        function* (target: Readable) {
          const gone = new HangarError({
            message: `${target.name} is not here any more.`,
          });
          const { name, path: wanted, type: kind } = target;
          if (kind === "mcp") {
            return (yield* readServer(target)) ?? (yield* gone);
          }
          const place = yield* Effect.findFirst(
            yield* candidates({ name, path: wanted, type: kind }),
            (one) => isThere(fs, one)
          );
          if (place._tag === "None") {
            return yield* gone;
          }
          const root = yield* fs.realPath(place.value);
          const { type } = yield* fs.stat(root);
          if (type !== "Directory") {
            return {
              files: [],
              location: place.value,
              path: "",
              text: yield* textOf(root),
            } satisfies FileContents;
          }
          const files = (yield* listFiles(root)).slice(0, maxFiles);
          const first =
            entrances.find((entrance) => files.includes(entrance)) ??
            files[0] ??
            "";
          const chosen = wanted === "" ? first : wanted;
          // Only what was listed, so a path can't lead out of the folder.
          if (!files.includes(chosen)) {
            return yield* gone;
          }
          return {
            files,
            location: path.join(place.value, chosen),
            path: chosen,
            text: yield* textOf(path.join(root, chosen)),
          } satisfies FileContents;
        },
        Effect.catchTag("PlatformError", (error) =>
          Effect.fail(new HangarError({ message: error.message }))
        )
      );

      return Contents.of({ read });
    })
  );
}
