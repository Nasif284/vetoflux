import { Badge } from "../../../shared/ui/badge.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import type {
  SaveStatusState,
  ValidationStatusState,
} from "../interfaces/policies.interfaces.ts";
import { formatWarningsBanner } from "../lib/validation-copy.ts";

export interface IEditorHeaderProps {
  readonly versionNo: number;
  readonly basedOnVersionNo: number | null;
  readonly ruleCount: number;
  readonly saveStatus: SaveStatusState;
  readonly isDirty: boolean;
  readonly validationStatus: ValidationStatusState;
  readonly canManage: boolean;
  /** The person must first read a banner: every action waits. */
  readonly isLocked: boolean;
  readonly onDiscard: () => void;
  readonly onValidate: () => void;
  readonly onPublish: () => void;
}

function formatSaveStatus(saveStatus: SaveStatusState): string {
  switch (saveStatus.kind) {
    case "saved":
      return "Saved";
    case "saving":
      return "Saving...";
    case "unfinished":
      return `Not saved · finish ${saveStatus.ruleKey}`;
    case "error":
    case "conflict":
    case "gone":
      return "Not saved";
  }
}

function formatCheckedTime(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function renderStatusBadge(
  validationStatus: ValidationStatusState,
  isDirty: boolean,
  saveStatus: SaveStatusState,
) {
  if (isDirty && validationStatus.kind !== "checking") {
    return <Badge tone="neutral" label="Not checked yet" showDot={false} />;
  }

  switch (validationStatus.kind) {
    case "checking":
      return <Badge tone="neutral" label="Checking..." showDot={false} />;
    case "valid_reloaded":
      return saveStatus.kind === "saved" ? (
        <Badge tone="approved" label="Valid" showDot={true} />
      ) : (
        <Badge tone="neutral" label="Not checked yet" showDot={false} />
      );
    case "valid": {
      const warningBanner = formatWarningsBanner(validationStatus.warnings);
      const count = warningBanner?.warningCount ?? 0;
      if (count > 0) {
        return (
          <Badge
            tone="held"
            label={`Valid · ${String(count)} ${count === 1 ? "warning" : "warnings"}`}
            showDot={true}
          />
        );
      }
      return <Badge tone="approved" label="Valid" showDot={true} />;
    }
    case "invalid": {
      const count = validationStatus.problems.length;
      return (
        <Badge
          tone="blocked"
          label={`${String(count)} ${count === 1 ? "problem" : "problems"}`}
          showDot={false}
        />
      );
    }
    case "unchecked":
    case "rate_limited":
    case "forbidden":
    case "unavailable":
      return <Badge tone="neutral" label="Not checked yet" showDot={false} />;
  }
}

export function EditorHeader({
  versionNo,
  basedOnVersionNo,
  ruleCount,
  saveStatus,
  isDirty,
  validationStatus,
  canManage,
  isLocked,
  onDiscard,
  onValidate,
  onPublish,
}: IEditorHeaderProps) {
  const baseLabel =
    basedOnVersionNo !== null ? `Based on v${String(basedOnVersionNo)}` : "No base version";
  const countLabel = `${String(ruleCount)} ${ruleCount === 1 ? "rule" : "rules"}`;
  const saveLabel = formatSaveStatus(saveStatus);

  const subtitleParts = [baseLabel, countLabel, saveLabel];
  if (!isDirty && saveStatus.kind === "saved") {
    if (validationStatus.kind === "valid_reloaded") {
      subtitleParts.push("validate again to see the warnings");
    } else if (validationStatus.kind === "valid") {
      const checkedTime = formatCheckedTime(validationStatus.validatedAt);
      if (checkedTime !== null) {
        subtitleParts.push(`checked at ${checkedTime}`);
      }
    }
  }

  const canClickDiscard = !isLocked && saveStatus.kind !== "conflict";

  const canClickValidate =
    !isLocked &&
    validationStatus.kind !== "checking" &&
    saveStatus.kind !== "unfinished" &&
    saveStatus.kind !== "conflict" &&
    saveStatus.kind !== "error" &&
    saveStatus.kind !== "saving";

  const canClickPublish =
    !isLocked && validationStatus.kind === "valid" && !isDirty && saveStatus.kind === "saved";

  return (
    <div className="flex w-full flex-wrap items-end justify-between gap-12">
      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <div className="flex items-center gap-8">
          <h1 className="text-heading-1 text-text-primary">{`Draft v${String(versionNo)}`}</h1>
          {renderStatusBadge(validationStatus, isDirty, saveStatus)}
        </div>
        <p className="text-body text-text-secondary">{subtitleParts.join(" · ")}</p>
      </div>

      {canManage ? (
        <div className="flex shrink-0 items-center gap-8">
          <Button variant="ghost" disabled={!canClickDiscard} onClick={onDiscard}>
            Discard draft
          </Button>
          <Button variant="secondary" disabled={!canClickValidate} onClick={onValidate}>
            Validate
          </Button>
          <Button variant="primary" disabled={!canClickPublish} onClick={onPublish}>
            Publish
          </Button>
        </div>
      ) : null}
    </div>
  );
}
