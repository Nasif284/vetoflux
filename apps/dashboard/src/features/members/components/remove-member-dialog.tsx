import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import type { IMemberSummary } from "../interfaces/members.interfaces.ts";

export interface IRemoveMemberDialogProps {
  readonly member: IMemberSummary | null;
  readonly workspaceName: string;
  readonly isPending: boolean;
  readonly error: IDisplayError | null;
  readonly onCancel: () => void;
  readonly onConfirm: (member: IMemberSummary) => void;
}

export function RemoveMemberDialog({
  member,
  workspaceName,
  isPending,
  error,
  onCancel,
  onConfirm,
}: IRemoveMemberDialogProps) {
  const title =
    member !== null
      ? `Remove ${member.displayName} (${member.email}) from ${workspaceName}?`
      : "";

  return (
    <Dialog
      open={member !== null}
      onClose={onCancel}
      title={title}
      footer={
        <>
          <Button variant="secondary" disabled={isPending} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={isPending}
            loading={isPending}
            onClick={() => {
              if (member !== null) {
                onConfirm(member);
              }
            }}
          >
            Remove member
          </Button>
        </>
      }
    >
      {error !== null ? (
        <Banner tone={error.tone} title={error.title} message={error.message} />
      ) : null}
    </Dialog>
  );
}
