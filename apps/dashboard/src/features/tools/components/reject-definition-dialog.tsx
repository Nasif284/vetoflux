import { useState } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { useRejectDefinition } from "../hooks/use-reject-definition.ts";
import type { IToolSummary, IToolVersion } from "../interfaces/tools.interfaces.ts";
import { versionLabel } from "../lib/review-state.ts";
import { isReviewOutdated, mapToolWriteError } from "../messages/tools.messages.ts";
import { ConfirmToolDialog } from "./confirm-tool-dialog.tsx";

export interface IRejectDefinitionDialogProps {
  readonly workspaceId: string;
  readonly tool: IToolSummary;
  readonly upstreamName: string;
  /** The definition on screen: exactly this one is rejected. */
  readonly version: IToolVersion;
  readonly onClose: () => void;
  /** Called when the page has something newer to show than this dialog. */
  readonly onOutdated: (error: unknown) => void;
}

export function RejectDefinitionDialog({
  workspaceId,
  tool,
  upstreamName,
  version,
  onClose,
  onOutdated,
}: IRejectDefinitionDialogProps) {
  const rejectDefinition = useRejectDefinition(workspaceId, tool.id);
  const [error, setError] = useState<IDisplayError | null>(null);
  const label = versionLabel(version);

  return (
    <ConfirmToolDialog
      title={`Reject ${label}?`}
      description={`${tool.name} · ${upstreamName}`}
      message="This is final. The tool stays held."
      confirmLabel={`Reject ${label}`}
      isPending={rejectDefinition.isPending}
      error={error}
      onCancel={onClose}
      onConfirm={() => {
        setError(null);
        rejectDefinition.mutate(version.id, {
          onSuccess: onClose,
          onError: (failure) => {
            if (isReviewOutdated(failure)) {
              onOutdated(failure);
            } else {
              setError(mapToolWriteError(failure));
            }
          },
        });
      }}
    />
  );
}
