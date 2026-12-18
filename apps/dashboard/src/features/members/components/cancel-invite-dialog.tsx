import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import type { InviteSummary } from "../interfaces/members.interfaces.ts";

export interface CancelInviteDialogProps {
  readonly invite: InviteSummary | null;
  readonly isPending: boolean;
  readonly error: DisplayError | null;
  readonly onKeep: () => void;
  readonly onConfirm: (invite: InviteSummary) => void;
}

export function CancelInviteDialog({
  invite,
  isPending,
  error,
  onKeep,
  onConfirm,
}: CancelInviteDialogProps) {
  const title = invite !== null ? `Cancel the invite to ${invite.email}?` : "";

  return (
    <Dialog
      open={invite !== null}
      onClose={onKeep}
      title={title}
      footer={
        <>
          <Button variant="secondary" disabled={isPending} onClick={onKeep}>
            Keep invite
          </Button>
          <Button
            variant="danger"
            disabled={isPending}
            loading={isPending}
            onClick={() => {
              if (invite !== null) {
                onConfirm(invite);
              }
            }}
          >
            Cancel invite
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
