import { useState } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Card } from "../../../shared/ui/card.tsx";
import { Checkbox } from "../../../shared/ui/checkbox.tsx";
import { TOOL_LABELS } from "../constants/tool-labels.ts";
import { useUpdateTool } from "../hooks/use-update-tool.ts";
import type { ToolLabels, IToolSummary } from "../interfaces/tools.interfaces.ts";
import { isVersionConflict, mapToolWriteError } from "../messages/tools.messages.ts";

export interface IToolLabelsCardProps {
  readonly workspaceId: string;
  readonly tool: IToolSummary;
  /** The definition on screen, which may be older than the tool's current one. */
  readonly shownId: string | null;
  readonly canManage: boolean;
  /** A later definition than the first one is not approved yet. */
  readonly awaitsNewReview: boolean;
  readonly onNotice: (notice: IDisplayError | null) => void;
}

interface IEditedLabels {
  readonly savedKey: string;
  readonly labels: ToolLabels;
}

export function ToolLabelsCard({
  workspaceId,
  tool,
  shownId,
  canManage,
  awaitsNewReview,
  onNotice,
}: IToolLabelsCardProps) {
  const updateTool = useUpdateTool(workspaceId, tool.id);
  const savedKey = JSON.stringify([tool.labels, tool.labelSource]);
  // Edits count only on top of the values they were made on, so no newer ones are overwritten.
  const [edited, setEdited] = useState<IEditedLabels | null>(null);
  const [confirmedId, setConfirmedId] = useState<string | null>(null);
  const labels = edited?.savedKey === savedKey ? edited.labels : tool.labels;

  function save(): void {
    onNotice(null);
    updateTool.mutate(
      { version: tool.version, ...labels },
      {
        onSuccess: () => {
          setConfirmedId(shownId);
          setEdited(null);
        },
        onError: (error) => {
          onNotice(mapToolWriteError(error));
          if (isVersionConflict(error)) {
            setEdited(null);
          }
        },
      },
    );
  }

  function sourceText(): string {
    if (tool.labelSource === "confirmed") {
      return awaitsNewReview && confirmedId !== tool.currentFingerprintId
        ? "Confirmed by a person, maybe for an earlier definition."
        : "Confirmed by a person.";
    }
    return canManage
      ? "Set to the safe default. Saving confirms them."
      : "Set to the safe default.";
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
      <p className="text-small text-text-tertiary">{sourceText()}</p>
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
