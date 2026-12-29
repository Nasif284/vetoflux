import { useState } from "react";
import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { useRemoveAgentGrant } from "../hooks/use-remove-agent-grant.ts";
import type { AgentGrant, AgentSummary } from "../interfaces/agents.interfaces.ts";
import { isNotFound } from "../messages/agents.messages.ts";
import { mapRemoveGrantError } from "../messages/grants.messages.ts";
import { ConfirmAgentDialog } from "./confirm-agent-dialog.tsx";

export interface RemoveGrantDialogProps {
  readonly workspaceId: string;
  readonly agent: AgentSummary;
  readonly grant: AgentGrant;
  readonly onClose: () => void;
  readonly onAlreadyRemoved: () => void;
}

export function RemoveGrantDialog({
  workspaceId,
  agent,
  grant,
  onClose,
  onAlreadyRemoved,
}: RemoveGrantDialogProps) {
  const removeGrant = useRemoveAgentGrant(workspaceId, agent.id);
  const [error, setError] = useState<DisplayError | null>(null);

  return (
    <ConfirmAgentDialog
      agent={agent}
      title={`Remove the grant for ${grant.upstreamName}?`}
      description={agent.name}
      message={`${agent.name} can't reach ${grant.upstreamName} once the change reaches the gateway. You can add the grant again.`}
      confirmLabel="Remove grant"
      confirmVariant="danger"
      isPending={removeGrant.isPending}
      error={error}
      onCancel={onClose}
      onConfirm={() => {
        setError(null);
        removeGrant.mutate(grant.upstreamId, {
          onSuccess: onClose,
          onError: (failure) => {
            if (isNotFound(failure)) {
              onAlreadyRemoved();
              return;
            }
            setError(mapRemoveGrantError(failure));
          },
        });
      }}
    />
  );
}
