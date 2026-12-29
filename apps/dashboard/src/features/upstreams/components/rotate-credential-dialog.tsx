import { useId, useState } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import { AuthTypes } from "../constants/auth-types.ts";
import { useRotateUpstreamCredential } from "../hooks/use-rotate-upstream-credential.ts";
import type { IUpstreamAuthInput, IUpstreamSummary } from "../interfaces/upstreams.interfaces.ts";
import { rotationTarget } from "../lib/rotation-target.ts";
import { authLabel } from "../messages/credential-label.messages.ts";
import {
  mapRotateCredentialError,
  ROTATION_TARGET_CHANGED_COPY,
} from "../messages/upstreams.messages.ts";
import { ErrorBanner } from "./error-banner.tsx";
import { RotateCredentialForm, type RotateFieldErrors } from "./rotate-credential-form.tsx";

export interface IRotateCredentialDialogProps {
  readonly workspaceId: string;
  readonly upstream: IUpstreamSummary;
  readonly onClose: () => void;
}

export function RotateCredentialDialog({
  workspaceId,
  upstream,
  onClose,
}: IRotateCredentialDialogProps) {
  const formId = useId();
  const { run: rotate, isPending } = useRotateUpstreamCredential(workspaceId, upstream.id);
  const [failure, setFailure] = useState<IDisplayError | null>(null);
  const target = rotationTarget(upstream);
  const [openedTarget] = useState(target);
  const hasCredential = upstream.authType !== AuthTypes.NONE;
  const targetChanged = target !== openedTarget && !isPending;

  function submit(
    auth: IUpstreamAuthInput,
    showFieldErrors: (fieldErrors: RotateFieldErrors | undefined) => void,
  ): void {
    setFailure(null);
    rotate(
      { auth, shown: upstream },
      {
        onDone: onClose,
        onFailed: (error) => {
          const mapped = mapRotateCredentialError(error, auth.authType);
          setFailure(mapped.banner ?? null);
          showFieldErrors(mapped.fieldErrors);
        },
      },
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      isBusy={isPending}
      title={
        hasCredential
          ? `Rotate credential for ${upstream.name}`
          : `Add a credential to ${upstream.name}`
      }
      description={
        hasCredential
          ? `${authLabel(upstream.kind, upstream.authType)} · now v${String(upstream.credentialVersion ?? 1)}`
          : "No credential now"
      }
      showCloseButton
      headerDivider
      centered
      className="max-w-[500px]"
      footer={
        <>
          <Button variant="secondary" disabled={isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={isPending}>
            {hasCredential ? "Rotate" : "Add credential"}
          </Button>
        </>
      }
    >
      <ErrorBanner error={failure ?? (targetChanged ? ROTATION_TARGET_CHANGED_COPY : null)} />
      {/* Security: another address means a new, empty form, so nothing typed can go there. */}
      <RotateCredentialForm key={target} formId={formId} upstream={upstream} onSubmit={submit} />
    </Dialog>
  );
}
