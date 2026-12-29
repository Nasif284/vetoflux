import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import { ErrorBanner } from "./error-banner.tsx";

export interface ConfirmUpstreamDialogProps {
  readonly title: string;
  readonly description: string;
  readonly message: string;
  readonly confirmLabel: string;
  readonly isPending: boolean;
  readonly error: DisplayError | null;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}

export function ConfirmUpstreamDialog({
  title,
  description,
  message,
  confirmLabel,
  isPending,
  error,
  onCancel,
  onConfirm,
}: ConfirmUpstreamDialogProps) {
  return (
    <Dialog
      open
      onClose={onCancel}
      isBusy={isPending}
      title={title}
      description={description}
      showCloseButton
      headerDivider
      centered
      footer={
        <>
          <Button variant="secondary" disabled={isPending} onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="danger" loading={isPending} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <ErrorBanner error={error} />
      <p className="text-body text-text-secondary">{message}</p>
    </Dialog>
  );
}
