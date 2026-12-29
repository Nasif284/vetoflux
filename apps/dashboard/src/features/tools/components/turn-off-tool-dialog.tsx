import { useState } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { ToolStatuses } from "../constants/tool-statuses.ts";
import { useUpdateTool } from "../hooks/use-update-tool.ts";
import type { IToolSummary } from "../interfaces/tools.interfaces.ts";
import { mapToolWriteError } from "../messages/tools.messages.ts";
import { ConfirmToolDialog } from "./confirm-tool-dialog.tsx";

export interface ITurnOffToolDialogProps {
  readonly workspaceId: string;
  readonly tool: IToolSummary;
  readonly upstreamName: string;
  readonly onClose: () => void;
}

export function TurnOffToolDialog({
  workspaceId,
  tool,
  upstreamName,
  onClose,
}: ITurnOffToolDialogProps) {
  const updateTool = useUpdateTool(workspaceId, tool.id);
  const [error, setError] = useState<IDisplayError | null>(null);

  return (
    <ConfirmToolDialog
      title={`Turn off ${tool.name}?`}
      description={upstreamName}
      message={`Every agent loses ${tool.name}, whatever its grants say. You can turn it on again at any time.`}
      confirmLabel="Turn off"
      isPending={updateTool.isPending}
      error={error}
      onCancel={onClose}
      onConfirm={() => {
        setError(null);
        updateTool.mutate(
          { version: tool.version, status: ToolStatuses.DISABLED },
          {
            onSuccess: onClose,
            onError: (failure) => {
              setError(mapToolWriteError(failure));
            },
          },
        );
      }}
    />
  );
}
