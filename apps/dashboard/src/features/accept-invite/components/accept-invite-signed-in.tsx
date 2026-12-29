import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import type { IInvitePreviewSummary } from "../interfaces/accept-invite.interfaces.ts";
import { InviteSummary } from "./invite-summary.tsx";

export interface IAcceptInviteSignedInProps {
  readonly preview: IInvitePreviewSummary;
  readonly acceptBanner: IDisplayError | null;
  readonly signOutError: IDisplayError | null;
  readonly isAccepting: boolean;
  readonly isSigningOut: boolean;
  readonly onAccept: () => void;
  readonly onSignOut: () => void;
}

export function AcceptInviteSignedIn({
  preview,
  acceptBanner,
  signOutError,
  isAccepting,
  isSigningOut,
  onAccept,
  onSignOut,
}: IAcceptInviteSignedInProps) {
  return (
    <div className="flex flex-col gap-20">
      <InviteSummary preview={preview} mode="signed-in" />

      {acceptBanner !== null ? (
        <Banner
          tone={acceptBanner.tone}
          title={acceptBanner.title}
          message={acceptBanner.message}
          role="alert"
        />
      ) : null}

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
        loading={isAccepting}
        onClick={onAccept}
      >
        Accept invite
      </Button>

      <div className="flex items-center justify-center gap-4 text-small text-text-secondary">
        <span>Not {preview.email}?</span>
        <Button
          variant="ghost"
          size="sm"
          disabled={isSigningOut || isAccepting}
          onClick={onSignOut}
        >
          Sign out
        </Button>
      </div>
    </div>
  );
}
