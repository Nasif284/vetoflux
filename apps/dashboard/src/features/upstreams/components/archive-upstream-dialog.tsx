import { useState } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import { KIND_LABELS } from "../constants/upstream-kinds.ts";
import { useArchiveUpstream } from "../hooks/use-archive-upstream.ts";
import type { IUpstreamDetail } from "../interfaces/upstreams.interfaces.ts";
import { isStillGranted, mapUpstreamWriteError } from "../messages/upstreams.messages.ts";
import { ConfirmUpstreamDialog } from "./confirm-upstream-dialog.tsx";
import { GrantedAgentList } from "./granted-agent-list.tsx";

export interface IArchiveUpstreamDialogProps {
  readonly workspaceId: string;
  readonly upstream: IUpstreamDetail;
  readonly buildAgentPath: (agentId: string) => string;
  readonly onClose: () => void;
  readonly onArchived: () => void;
}

export function ArchiveUpstreamDialog({
  workspaceId,
  upstream,
  buildAgentPath,
  onClose,
  onArchived,
}: IArchiveUpstreamDialogProps) {
  const archiveUpstream = useArchiveUpstream(workspaceId, upstream.id);
  const [error, setError] = useState<IDisplayError | null>(null);
  const [stillGranted, setStillGranted] = useState(false);

  if (stillGranted) {
    return (
      <Dialog
        open
        onClose={onClose}
        title={`${upstream.name} is still in use`}
        description="Still granted to:"
        showCloseButton
        headerDivider
        centered
        footer={
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        }
      >
        <p className="text-body text-text-secondary">
          Remove those grants first. Then you can archive the upstream.
        </p>
        <GrantedAgentList agents={upstream.grantedAgents} buildAgentPath={buildAgentPath} />
      </Dialog>
    );
  }

  return (
    <ConfirmUpstreamDialog
      title={`Archive ${upstream.name}?`}
      description={KIND_LABELS[upstream.kind]}
      message="Its tools are archived too, and its calls are refused once the change reaches the gateway. This can’t be undone."
      confirmLabel="Archive upstream"
      isPending={archiveUpstream.isPending}
      error={error}
      onCancel={onClose}
      onConfirm={() => {
        setError(null);
        archiveUpstream.mutate(undefined, {
          onSuccess: onArchived,
          onError: (failure) => {
            if (isStillGranted(failure)) {
              setStillGranted(true);
              return;
            }
            setError(mapUpstreamWriteError(failure));
          },
        });
      }}
    />
  );
}
