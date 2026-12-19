import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import { ROLE_LABELS, Roles, type WorkspaceRole } from "../../workspaces/index.ts";
import type { MemberSummary } from "../interfaces/members.interfaces.ts";

export interface PendingRoleChange {
  readonly member: MemberSummary;
  readonly nextRole: WorkspaceRole;
}

export interface ChangeRoleDialogProps {
  readonly pending: PendingRoleChange | null;
  readonly isPending: boolean;
  readonly error: DisplayError | null;
  readonly onCancel: () => void;
  readonly onConfirm: (pending: PendingRoleChange) => void;
}

export function ChangeRoleDialog({
  pending,
  isPending,
  error,
  onCancel,
  onConfirm,
}: ChangeRoleDialogProps) {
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
