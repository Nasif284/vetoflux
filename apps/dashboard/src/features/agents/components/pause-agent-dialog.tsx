import { useState } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { useUpdateAgent } from "../hooks/use-update-agent.ts";
import type { IAgentSummary } from "../interfaces/agents.interfaces.ts";
import { mapAgentWriteError } from "../messages/agents.messages.ts";
import { ConfirmAgentDialog } from "./confirm-agent-dialog.tsx";

export interface IPauseAgentDialogProps {
  readonly workspaceId: string;
  readonly agent: IAgentSummary;
  readonly onClose: () => void;
}

export function PauseAgentDialog({ workspaceId, agent, onClose }: IPauseAgentDialogProps) {
  const updateAgent = useUpdateAgent(workspaceId, agent.id);
  const [error, setError] = useState<IDisplayError | null>(null);

  return (
    <ConfirmAgentDialog
      agent={agent}
      title={`Pause ${agent.name}?`}
      message="Every call from this agent is blocked once the change reaches the gateway. Its keys, grants and limits are kept, and you can resume it at any time."
      confirmLabel="Pause agent"
      confirmVariant="primary"
      isPending={updateAgent.isPending}
      error={error}
      onCancel={onClose}
      onConfirm={() => {
        setError(null);
        updateAgent.mutate(
          { version: agent.version, status: "paused" },
          {
            onSuccess: onClose,
            onError: (failure) => {
              setError(mapAgentWriteError(failure));
            },
          },
        );
      }}
    />
  );
}
