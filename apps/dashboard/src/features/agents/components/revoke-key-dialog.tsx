import { useId, useState } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { formatDate } from "../../../shared/lib/format-date.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import { Select } from "../../../shared/ui/select.tsx";
import { REVOKE_REASON_OPTIONS, RevokeReasons } from "../constants/revoke-reasons.ts";
import { useRevokeAgentKey } from "../hooks/use-revoke-agent-key.ts";
import type { IAgentKeySummary, RevokeReason } from "../interfaces/agents.interfaces.ts";
import { isAlreadyRevoked, mapRevokeKeyError } from "../messages/agents.messages.ts";
import { ErrorBanner } from "./error-banner.tsx";

export interface IRevokeKeyDialogProps {
  readonly workspaceId: string;
  readonly agentId: string;
  readonly agentName: string;
  readonly agentKey: IAgentKeySummary;
  readonly onClose: () => void;
  readonly onAlreadyRevoked: () => void;
}

export function RevokeKeyDialog({
  workspaceId,
  agentId,
  agentName,
  agentKey,
  onClose,
  onAlreadyRevoked,
}: IRevokeKeyDialogProps) {
  const id = useId();
  const revokeKey = useRevokeAgentKey(workspaceId, agentId);
  const [reason, setReason] = useState<RevokeReason>(RevokeReasons.ROTATED);
  const [error, setError] = useState<IDisplayError | null>(null);

  function revoke(): void {
    setError(null);
    revokeKey.mutate(
      { keyId: agentKey.id, reason },
      {
        onSuccess: onClose,
        onError: (failure) => {
          if (isAlreadyRevoked(failure)) {
            onAlreadyRevoked();
            return;
          }
          setError(mapRevokeKeyError(failure));
        },
      },
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      isBusy={revokeKey.isPending}
      title={`Revoke ${agentKey.keyPrefix}…?`}
      description={`${agentName} · ${agentKey.mode} key · created ${formatDate(agentKey.createdAt)}`}
      showCloseButton
      headerDivider
      centered
      footer={
        <>
          <Button variant="secondary" disabled={revokeKey.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={revokeKey.isPending} onClick={revoke}>
            Revoke key
          </Button>
        </>
      }
    >
      <ErrorBanner error={error} />
      <p className="text-body text-text-secondary">
        Calls with this key fail with VF_KEY_INVALID once the change reaches the gateway. This can’t
        be undone; the key stays listed as revoked.
      </p>
      <Select
        id={`${id}-reason`}
        label="Reason"
        value={reason}
        options={REVOKE_REASON_OPTIONS}
        onChange={(event) => {
          const chosen = REVOKE_REASON_OPTIONS.find(({ value }) => value === event.target.value);
          if (chosen !== undefined) {
            setReason(chosen.value);
          }
        }}
      />
    </Dialog>
  );
}
