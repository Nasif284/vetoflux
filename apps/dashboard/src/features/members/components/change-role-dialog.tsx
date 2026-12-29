import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import { ROLE_LABELS, Roles, type WorkspaceRole } from "../../workspaces/index.ts";
import type { IMemberSummary } from "../interfaces/members.interfaces.ts";

export interface IPendingRoleChange {
  readonly member: IMemberSummary;
  readonly nextRole: WorkspaceRole;
}

export interface IChangeRoleDialogProps {
  readonly pending: IPendingRoleChange | null;
  readonly isPending: boolean;
  readonly error: IDisplayError | null;
  readonly onCancel: () => void;
  readonly onConfirm: (pending: IPendingRoleChange) => void;
}

export function ChangeRoleDialog({
  pending,
  isPending,
  error,
  onCancel,
  onConfirm,
}: IChangeRoleDialogProps) {
  const title =
    pending !== null
      ? `Change ${pending.member.displayName}'s role from ${ROLE_LABELS[pending.member.role]} to ${ROLE_LABELS[pending.nextRole]}?`
      : "";
  const description =
    pending !== null && pending.nextRole === Roles.OWNER
      ? "Owners can do everything in this workspace, including removing other owners."
      : undefined;

  return (
    <Dialog
      open={pending !== null}
      onClose={onCancel}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" disabled={isPending} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={isPending}
            loading={isPending}
            onClick={() => {
              if (pending !== null) {
                onConfirm(pending);
              }
            }}
          >
            Change role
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
