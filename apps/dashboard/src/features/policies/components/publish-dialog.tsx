import { useId, useState } from "react";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import { Textarea } from "../../../shared/ui/textarea.tsx";
import type { IDraftWarning } from "../interfaces/policies.interfaces.ts";
import type { IRuleDiff } from "../lib/compare-rules.ts";
import { formatWarningsBanner } from "../lib/validation-copy.ts";
import { validateChangeNote } from "../validators/change-note.schema.ts";
import { ChangeSummary } from "./change-summary.tsx";

export interface IPublishDialogProps {
  readonly open: boolean;
  readonly versionNo: number;
  readonly baseVersionNo: number | null;
  readonly diff: IRuleDiff;
  readonly warnings: readonly IDraftWarning[];
  readonly isPublishing: boolean;
  readonly onClose: () => void;
  readonly onConfirm: (changeNote: string) => void;
}

function formatSubtitle(
  baseVersionNo: number | null,
  diff: IRuleDiff,
  warningCount: number,
): string {
  const parts: string[] = ["Valid"];
  if (warningCount > 0) {
    parts.push(`${String(warningCount)} ${warningCount === 1 ? "warning" : "warnings"}`);
  }

  const diffParts: string[] = [];
  if (diff.added.length > 0) {
    diffParts.push(`${String(diff.added.length)} new`);
  }
  if (diff.changed.length > 0) {
    diffParts.push(`${String(diff.changed.length)} changed`);
  }
  if (diff.removed.length > 0) {
    diffParts.push(`${String(diff.removed.length)} removed`);
  }
  if (diff.switchedOff.length > 0) {
    diffParts.push(`${String(diff.switchedOff.length)} switched off`);
  }

  const since = baseVersionNo !== null ? ` since v${String(baseVersionNo)}` : "";
  if (diffParts.length > 0) {
    parts.push(`${diffParts.join(", ")}${since}`);
  } else {
    parts.push(`no rule changes${since}`);
  }

  return parts.join(" · ");
}

export function PublishDialog({
  open,
  versionNo,
  baseVersionNo,
  diff,
  warnings,
  isPublishing,
  onClose,
  onConfirm,
}: IPublishDialogProps) {
  const noteFieldId = useId();
  const [changeNote, setChangeNote] = useState("");
  const [noteError, setNoteError] = useState<string | undefined>(undefined);

  const warningsCopy = formatWarningsBanner(warnings);
  const warningCount = warningsCopy?.warningCount ?? 0;
  const subtitle = formatSubtitle(baseVersionNo, diff, warningCount);

  function handleConfirm(): void {
    const validationError = validateChangeNote(changeNote);
    if (validationError !== null) {
      setNoteError(validationError);
      return;
    }
    onConfirm(changeNote.trim());
  }

  const footer = (
    <>
      <Button variant="secondary" disabled={isPublishing} onClick={onClose}>
        Cancel
      </Button>
      <Button variant="primary" disabled={isPublishing} onClick={handleConfirm}>
        {isPublishing ? "Publishing…" : `Publish v${String(versionNo)}`}
      </Button>
    </>
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Publish draft v${String(versionNo)}?`}
      description={subtitle}
      showCloseButton={true}
      headerDivider={true}
      isBusy={isPublishing}
      isWide
      footer={footer}
    >
      {warningsCopy !== null ? (
        <Banner
          tone="held"
          title={
            warningsCopy.warningCount === 1
              ? "1 warning"
              : `${String(warningsCopy.warningCount)} warnings`
          }
          message={warningsCopy.message}
        />
      ) : null}

      <Textarea
        id={noteFieldId}
        label="Change note · required"
        value={changeNote}
        rows={3}
        help="Every member can read this note. Up to 1,000 characters."
        error={noteError}
        disabled={isPublishing}
        onChange={(event) => {
          setChangeNote(event.target.value);
          if (noteError !== undefined) {
            setNoteError(undefined);
          }
        }}
      />

      <ChangeSummary baseVersionNo={baseVersionNo} diff={diff} />

      <p className="text-body text-text-secondary">
        {baseVersionNo !== null
          ? `v${String(versionNo)} becomes the published policy. v${String(baseVersionNo)} is kept and never changes. The gateway follows within a few seconds.`
          : `v${String(versionNo)} becomes the published policy. The gateway follows within a few seconds.`}
      </p>
    </Dialog>
  );
}
