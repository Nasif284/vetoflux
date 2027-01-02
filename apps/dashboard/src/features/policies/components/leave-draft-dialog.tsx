import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import type { SaveStatusState } from "../interfaces/policies.interfaces.ts";

export interface ILeaveDraftDialogProps {
  readonly open: boolean;
  readonly versionNo: number;
  readonly saveStatus: SaveStatusState;
  readonly onKeepEditing: () => void;
  readonly onLeaveWithoutSaving: () => void;
}

export function LeaveDraftDialog({
  open,
  versionNo,
  saveStatus,
  onKeepEditing,
  onLeaveWithoutSaving,
}: ILeaveDraftDialogProps) {
  const description =
    saveStatus.kind === "unfinished"
      ? `Draft v${String(versionNo)} · ${saveStatus.ruleKey} is not finished`
      : `Draft v${String(versionNo)} · your last changes are not saved`;

  return (
    <Dialog
      open={open}
      onClose={onKeepEditing}
      title="Leave without saving?"
      description={description}
      showCloseButton={true}
      headerDivider={true}
      footer={
        <>
          <Button variant="secondary" onClick={onKeepEditing}>
            Keep editing
          </Button>
          <Button variant="danger" onClick={onLeaveWithoutSaving}>
            Leave without saving
          </Button>
        </>
      }
    >
      <p className="text-body text-text-secondary">
        Changes since the last save are lost. The rest of the draft stays.
      </p>
    </Dialog>
  );
}
