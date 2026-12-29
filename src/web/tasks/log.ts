import type { TaskEvent } from "../../shared/domain.ts";

export interface LogLine {
  readonly text: string;
  readonly type: "command" | "output" | "failure";
}
export interface TaskLog {
  readonly failed: readonly string[];
  readonly finished: boolean;
  readonly lines: readonly LogLine[];
}
export const emptyLog: TaskLog = { failed: [], finished: false, lines: [] };
const maxLines = 500;

export const addToLog = (log: TaskLog, event: TaskEvent): TaskLog => {
  const withLine = (type: LogLine["type"], text: string): TaskLog => ({
    ...log,
    lines: [...log.lines, { text, type }].slice(-maxLines),
  });
  switch (event._tag) {
    case "Started": {
      return withLine("command", event.command);
    }
    case "Output": {
      return withLine("output", event.line);
    }
    case "Failed": {
      return withLine("failure", `This step failed: ${event.command}`);
    }
    case "Finished": {
      return { ...log, failed: event.failed, finished: true };
    }
    default: {
      return event satisfies never;
    }
  }
};

/** Whether a step failed because nobody could type a password. */
export const needsPassword = ({ lines }: TaskLog) =>
  lines.some(({ text }) => /(?:password|terminal) is required/u.test(text));

export const failedSteps = ({ failed }: TaskLog) =>
  failed.length === 1 ? "One step failed." : `${failed.length} steps failed.`;
