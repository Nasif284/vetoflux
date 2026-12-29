import { useId, useState, type SyntheticEvent } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { createIdempotencyKeyTracker } from "../../../shared/lib/idempotency-key.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import { Radio } from "../../../shared/ui/radio.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import {
  INVITE_ROLE_DESCRIPTIONS,
  INVITE_ROLE_VALUES,
  ROLE_LABELS,
  Roles,
} from "../../workspaces/index.ts";
import type { ICreateMemberInviteInput, InviteRole } from "../interfaces/members.interfaces.ts";
import { inviteTeammateSchema } from "../validators/invite-teammate.schema.ts";

export interface IInviteFieldError {
  readonly field: "email" | "role";
  readonly message: string;
}

export interface IInviteTeammateDialogProps {
  readonly isPending: boolean;
  readonly submitError: IDisplayError | null;
  readonly fieldError?: IInviteFieldError | null;
  readonly onClose: () => void;
  readonly onSubmit: (input: ICreateMemberInviteInput) => void;
}

export function InviteTeammateDialog({
  isPending,
  submitError,
  fieldError = null,
  onClose,
  onSubmit,
}: IInviteTeammateDialogProps) {
  const formId = useId();
  const emailId = useId();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InviteRole>(Roles.VIEWER);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [keyTracker] = useState(() => createIdempotencyKeyTracker());

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    const parsed = inviteTeammateSchema.safeParse({ email, role });
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      setEmailError(firstIssue?.message ?? "Enter a valid email address.");
      return;
    }
    setEmailError(null);
    const idempotencyKey = keyTracker.keyFor(`${parsed.data.email}|${parsed.data.role}`);
    onSubmit({
      email: parsed.data.email,
      role: parsed.data.role,
      idempotencyKey,
    });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Invite a teammate"
      description="They get an email with a link that works for 7 days"
      showCloseButton
      headerDivider
      className="max-w-[500px] bg-bg-page"
      footer={
        <>
          <Button variant="secondary" disabled={isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={isPending}
            loading={isPending}
            onClick={() => {
              const form = document.getElementById(formId);
              if (form instanceof HTMLFormElement) {
                form.requestSubmit();
              }
            }}
          >
            Send invite
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} noValidate className="flex flex-col gap-16">
        {submitError !== null ? (
          <Banner
            tone={submitError.tone}
            title={submitError.title}
            message={submitError.message}
          />
        ) : null}

        <TextField
          id={emailId}
          label="Email"
          type="email"
          value={email}
          disabled={isPending}
          error={emailError ?? (fieldError?.field === "email" ? fieldError.message : undefined)}
          onChange={(event) => {
            setEmail(event.target.value);
            if (emailError !== null) {
              setEmailError(null);
            }
          }}
        />

        <div className="flex flex-col gap-8">
          <span className="text-small-medium text-text-primary">Role</span>
          <div className="flex flex-col gap-8">
            {INVITE_ROLE_VALUES.map((optionRole) => (
              <div key={optionRole} className="flex items-baseline gap-8">
                <Radio
                  id={`${formId}-role-${optionRole}`}
                  name="invite-role"
                  value={optionRole}
                  label={ROLE_LABELS[optionRole]}
                  checked={role === optionRole}
                  disabled={isPending}
                  onChange={() => {
                    setRole(optionRole);
                  }}
                />
                <span className="flex-1 text-small text-text-tertiary">
                  {INVITE_ROLE_DESCRIPTIONS[optionRole]}
                </span>
              </div>
            ))}
          </div>
          {fieldError?.field === "role" ? (
            <p className="text-small text-status-blocked" role="alert">
              {fieldError.message}
            </p>
          ) : null}
          <p className="text-small text-text-tertiary">
            Owner can&apos;t be given by invite; change a member&apos;s role later instead.
          </p>
        </div>
      </form>
    </Dialog>
  );
}
