import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { IconAlert } from "../../../shared/ui/icons/alert.tsx";
import type { IInvitePreviewSummary } from "../interfaces/accept-invite.interfaces.ts";

export interface IAcceptInviteWrongEmailProps {
  readonly preview: IInvitePreviewSummary;
  readonly sessionEmail: string;
  readonly isSigningOut: boolean;
  readonly signOutError: IDisplayError | null;
  readonly onSignOut: () => void;
}

export function AcceptInviteWrongEmail({
  preview,
  sessionEmail,
  isSigningOut,
  signOutError,
  onSignOut,
}: IAcceptInviteWrongEmailProps) {
  return (
    <div className="flex flex-col gap-20">
      <div className="flex h-[48px] w-[48px] items-center justify-center rounded-lg bg-status-held-bg text-status-held">
        <IconAlert size={22} />
      </div>
      <div className="flex flex-col gap-8">
        <h1 className="text-heading-1 text-text-primary">This invite is for a different email</h1>
        <p className="text-body text-text-secondary">
          This invite to {preview.workspaceName} is for {preview.email}, but you&apos;re signed in
          as {sessionEmail}. Sign out, then sign in with {preview.email}.
        </p>
      </div>
      {signOutError !== null ? (
        <Banner
          tone={signOutError.tone}
          title={signOutError.title}
          message={signOutError.message}
          action={
            <Button variant="ghost" size="sm" onClick={onSignOut}>
              Retry
            </Button>
          }
        />
      ) : null}
      <Button
        variant="primary"
        className="w-full"
        loading={isSigningOut}
        onClick={onSignOut}
      >
        Sign out
      </Button>
    </div>
  );
}
