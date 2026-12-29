import { Effect, Queue, Ref, Stream } from "effect";

import type { TaskEvent } from "../../shared/domain.ts";
import { describe } from "./shell.ts";
import type { Command, Shell } from "./shell.ts";

/** Runs one step and says whether it worked. */
export type Run = (...command: Command) => Effect.Effect<boolean>;

/** Does the work without a terminal and reports what happens. */
export const asEvents = <E>(
  shell: Shell["Service"],
  work: (run: Run) => Effect.Effect<void, E>
) =>
  Stream.callback<TaskEvent, E>(
    Effect.fnUntraced(function* (queue) {
      const failed = yield* Ref.make<readonly string[]>([]);
      const run: Run = Effect.fnUntraced(function* (...command) {
        const text = describe(command);
        yield* Queue.offer(queue, { _tag: "Started", command: text });
        const worked = yield* shell.lines(...command).pipe(
          Stream.runFoldEffect(
            () => false,
            (last, line) =>
              typeof line === "boolean"
                ? Effect.succeed(line)
                : Queue.offer(queue, { _tag: "Output", line }).pipe(
                    Effect.as(last)
                  )
          )
        );
        if (!worked) {
          yield* Ref.update(failed, (all) => [...all, text]);
          yield* Queue.offer(queue, { _tag: "Failed", command: text });
        }
        return worked;
      });
      yield* work(run);
      yield* Queue.offer(queue, {
        _tag: "Finished",
        failed: yield* Ref.get(failed),
      });
      yield* Queue.end(queue);
    })
  );
