import { useState } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { useArchiveAgent } from "../hooks/use-archive-agent.ts";
import type { IAgentSummary } from "../interfaces/agents.interfaces.ts";
import { mapAgentWriteError } from "../messages/agents.messages.ts";
import { ConfirmAgentDialog } from "./confirm-agent-dialog.tsx";

export interface IArchiveAgentDialogProps {
  readonly workspaceId: string;
  readonly agent: IAgentSummary;
  readonly onClose: () => void;
  readonly onArchived: () => void;
}

export function ArchiveAgentDialog({
  workspaceId,
  agent,
  onClose,
  onArchived,
}: IArchiveAgentDialogProps) {
  const archiveAgent = useArchiveAgent(workspaceId, agent.id);
  const [error, setError] = useState<IDisplayError | null>(null);

  return (
    <ConfirmAgentDialog
      agent={agent}
      title={`Archive ${agent.name}?`}
      message={`Archiving revokes its keys, and its calls are refused once the change reaches the gateway. This can’t be undone. The name ${agent.name} can be used again.`}
      confirmLabel="Archive agent"
      confirmVariant="danger"
      isPending={archiveAgent.isPending}
      error={error}
      onCancel={onClose}
      onConfirm={() => {
        setError(null);
        archiveAgent.mutate(undefined, {
          onSuccess: onArchived,
          onError: (failure) => {
            setError(mapAgentWriteError(failure));
          },
        });
      }}
    />
  );
}
