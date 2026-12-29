import { Button } from "../../../shared/ui/button.tsx";
import { IconPause } from "../../../shared/ui/icons/pause.tsx";
import type { AgentStatus } from "../interfaces/agents.interfaces.ts";

export interface IPauseResumeButtonProps {
  readonly status: AgentStatus;
  readonly size?: "md" | "sm";
  readonly isResuming: boolean;
  readonly onPause: () => void;
  readonly onResume: () => void;
}

export function PauseResumeButton({
  status,
  size = "md",
  isResuming,
  onPause,
  onResume,
}: IPauseResumeButtonProps) {
  if (status === "paused") {
    return (
      <Button variant="secondary" size={size} loading={isResuming} onClick={onResume}>
        Resume agent
      </Button>
    );
  }
  return (
    <Button
      variant="secondary"
      size={size}
      icon={<IconPause size={size === "sm" ? 14 : 16} />}
      onClick={onPause}
    >
      Pause agent
    </Button>
  );
}
