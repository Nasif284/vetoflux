import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import type { IAgentSummary } from "../interfaces/agents.interfaces.ts";
import { ErrorBanner } from "./error-banner.tsx";

export interface IConfirmAgentDialogProps {
  readonly agent: IAgentSummary;
  readonly title: string;
  /** The environment of the agent when it is left out. */
  readonly description?: string;
  readonly message: string;
  readonly confirmLabel: string;
  readonly confirmVariant: "primary" | "danger";
  readonly isPending: boolean;
  readonly error: IDisplayError | null;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}

export function ConfirmAgentDialog({
  agent,
  title,
  description = agent.environment,
  message,
  confirmLabel,
  confirmVariant,
  isPending,
  error,
  onCancel,
  onConfirm,
}: IConfirmAgentDialogProps) {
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
          <Button variant={confirmVariant} loading={isPending} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <ErrorBanner error={error} />
      <p className="text-body wrap-anywhere text-text-secondary">{message}</p>
    </Dialog>
  );
}
