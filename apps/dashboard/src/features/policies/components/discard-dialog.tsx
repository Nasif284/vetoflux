import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import type { IRuleDiff } from "../lib/compare-rules.ts";

export interface IDiscardDialogProps {
  readonly open: boolean;
  readonly versionNo: number;
  readonly basedOnVersionNo: number | null;
  readonly activeVersionNo: number | null;
  readonly ruleCount: number;
  readonly diff: IRuleDiff | null;
  readonly isDiscarding: boolean;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}

function buildDescription(
  basedOnVersionNo: number | null,
  ruleCount: number,
  diff: IRuleDiff | null,
): string {
  if (basedOnVersionNo === null) {
    return `No base version · ${String(ruleCount)} ${ruleCount === 1 ? "rule" : "rules"}`;
  }
  if (diff === null) {
    return `Based on v${String(basedOnVersionNo)}`;
  }
  const parts: string[] = [];
  if (diff.added.length > 0) {
    parts.push(`${String(diff.added.length)} new`);
  }
  if (diff.changed.length > 0) {
    parts.push(`${String(diff.changed.length)} changed`);
  }
  if (diff.removed.length > 0) {
    parts.push(`${String(diff.removed.length)} removed`);
  }
  if (diff.switchedOff.length > 0) {
    parts.push(`${String(diff.switchedOff.length)} switched off`);
  }
  if (parts.length === 0) {
    return `Based on v${String(basedOnVersionNo)} · no rule changes`;
  }
  return `Based on v${String(basedOnVersionNo)} · ${parts.join(", ")}`;
}

export function DiscardDialog({
  open,
  versionNo,
  basedOnVersionNo,
  activeVersionNo,
  ruleCount,
  diff,
  isDiscarding,
  onClose,
  onConfirm,
}: IDiscardDialogProps) {
  const description = buildDescription(basedOnVersionNo, ruleCount, diff);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Discard draft v${String(versionNo)}?`}
      description={description}
      showCloseButton={true}
      headerDivider={false}
      isBusy={isDiscarding}
      footer={
        <>
          <Button variant="secondary" disabled={isDiscarding} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={isDiscarding} onClick={onConfirm}>
            Discard draft
          </Button>
        </>
      }
    >
      <p className="text-body text-text-secondary">
        {`v${String(versionNo)} is closed and can’t be published. It stays in the version history, where every member can read it.`}
        {activeVersionNo !== null
          ? ` The published policy (v${String(activeVersionNo)}) stays as it is.`
          : ""}
      </p>
    </Dialog>
  );
}
