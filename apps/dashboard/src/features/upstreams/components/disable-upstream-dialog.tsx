import { useState } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { KIND_LABELS } from "../constants/upstream-kinds.ts";
import { UpstreamStatuses } from "../constants/upstream-statuses.ts";
import { useUpdateUpstream } from "../hooks/use-update-upstream.ts";
import type { IUpstreamSummary } from "../interfaces/upstreams.interfaces.ts";
import { mapUpstreamWriteError } from "../messages/upstreams.messages.ts";
import { ConfirmUpstreamDialog } from "./confirm-upstream-dialog.tsx";

export interface IDisableUpstreamDialogProps {
  readonly workspaceId: string;
  readonly upstream: IUpstreamSummary;
  readonly onClose: () => void;
}

export function DisableUpstreamDialog({
  workspaceId,
  upstream,
  onClose,
}: IDisableUpstreamDialogProps) {
  const { run: updateUpstream, isPending } = useUpdateUpstream(workspaceId, upstream.id);
  const [error, setError] = useState<IDisplayError | null>(null);

  return (
    <ConfirmUpstreamDialog
      title={`Disable ${upstream.name}?`}
      description={KIND_LABELS[upstream.kind]}
      message={`Every call to ${upstream.name} is refused once the change reaches the gateway. Its grants, tools and credential are kept, and you can enable it at any time.`}
      confirmLabel="Disable upstream"
      isPending={isPending}
      error={error}
      onCancel={onClose}
      onConfirm={() => {
        setError(null);
        updateUpstream(
          { version: upstream.version, status: UpstreamStatuses.DISABLED },
          {
            onDone: onClose,
            onFailed: (failure) => {
              setError(mapUpstreamWriteError(failure));
            },
          },
        );
      }}
    />
  );
}
