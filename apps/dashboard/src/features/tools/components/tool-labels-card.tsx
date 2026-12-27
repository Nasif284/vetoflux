import { useState } from "react";
import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Card } from "../../../shared/ui/card.tsx";
import { Checkbox } from "../../../shared/ui/checkbox.tsx";
import { TOOL_LABELS } from "../constants/tool-labels.ts";
import { useUpdateTool } from "../hooks/use-update-tool.ts";
import type { ToolLabels, ToolSummary } from "../interfaces/tools.interfaces.ts";
import { mapToolWriteError } from "../messages/tools.messages.ts";

export interface ToolLabelsCardProps {
  readonly workspaceId: string;
  readonly tool: ToolSummary;
  readonly canManage: boolean;
  readonly onNotice: (notice: DisplayError | null) => void;
}

interface EditedLabels {
  readonly savedKey: string;
  readonly labels: ToolLabels;
}

export function ToolLabelsCard({ workspaceId, tool, canManage, onNotice }: ToolLabelsCardProps) {
  const updateTool = useUpdateTool(workspaceId, tool.id);
  const savedKey = JSON.stringify([tool.labels, tool.labelSource]);
  // Edits count only on top of the values they were made on, so no newer ones are overwritten.
  const [edited, setEdited] = useState<EditedLabels | null>(null);
  const labels = edited?.savedKey === savedKey ? edited.labels : tool.labels;

  function save(): void {
    onNotice(null);
    updateTool.mutate(
      { version: tool.version, ...labels },
      {
        onError: (error) => {
          onNotice(mapToolWriteError(error));
        },
        onSettled: () => {
          setEdited(null);
        },
      },
    );
  }

  return (
    <Card
      title="Labels"
      description="Rules and injection defense use these. They apply to every agent."
    >
      {TOOL_LABELS.map(({ field, code, name }) => (
        <Checkbox
          key={field}
          label={name}
          code={code}
          checked={labels[field]}
          disabled={!canManage || updateTool.isPending}
          onChange={(checked) => {
            setEdited({ savedKey, labels: { ...labels, [field]: checked } });
          }}
        />
      ))}
      <p className="text-small text-text-tertiary">
        {tool.labelSource === "confirmed"
          ? "Confirmed by a person."
          : canManage
            ? "Set to the safe default. Saving confirms them."
            : "Set to the safe default."}
      </p>
      {canManage ? (
        <div className="flex w-full justify-end">
          <Button variant="secondary" size="sm" loading={updateTool.isPending} onClick={save}>
            Save labels
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
