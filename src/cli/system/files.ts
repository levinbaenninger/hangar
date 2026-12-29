import { Effect, Option } from "effect";
import type { FileSystem } from "effect";

/** Whether a file or folder is there, also when a folder above it can't be read. */
export const isThere = (fs: FileSystem.FileSystem, path: string) =>
  fs.exists(path).pipe(Effect.orElseSucceed(() => false));

/** What is in a folder. Nothing, when there is no such folder. */
export const namesIn = (fs: FileSystem.FileSystem, folder: string) =>
  fs.readDirectory(folder).pipe(Effect.orElseSucceed((): string[] => []));

/** When a file last changed, in milliseconds. */
export const changedAt = ({ mtime }: FileSystem.File.Info) =>
  Option.getOrNull(Option.map(mtime, (at) => at.getTime()));
