import type { LocalPort } from "../../shared/domain.ts";
import { ActionRow, RowIcon } from "../components/action-row.tsx";
import { Button } from "../components/ui/button.tsx";

/** A port that only this machine can open, until it is shared. */
export const PortRow = (props: {
  readonly entry: LocalPort;
  readonly busy: boolean;
  readonly onShare: () => void;
}) => (
  <li>
    <ActionRow
      icon={<RowIcon name="tool" />}
      title={props.entry.program}
      about={`Port ${props.entry.port}`}
    >
      <Button
        size="sm"
        variant="outline"
        disabled={props.busy}
        onClick={() => {
          props.onShare();
        }}
        aria-label={`Share port ${props.entry.port}, ${props.entry.program}`}
      >
        Share
      </Button>
    </ActionRow>
  </li>
);
