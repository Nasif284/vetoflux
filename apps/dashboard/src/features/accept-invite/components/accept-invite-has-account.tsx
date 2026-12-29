import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { GoogleButton, SignInForm } from "../../auth/index.ts";
import type { IInvitePreviewSummary } from "../interfaces/accept-invite.interfaces.ts";
import { InviteSummary } from "./invite-summary.tsx";

export interface IAcceptInviteHasAccountProps {
  readonly preview: IInvitePreviewSummary;
  readonly appPath: string;
  readonly forgotPasswordPath: string;
  readonly showAlreadyHasAccountBanner: boolean;
  readonly acceptBanner: IDisplayError | null;
  readonly isAccepting: boolean;
  readonly onSignedIn: () => void;
}

export function AcceptInviteHasAccount({
  preview,
  appPath,
  forgotPasswordPath,
  showAlreadyHasAccountBanner,
  acceptBanner,
  isAccepting,
  onSignedIn,
}: IAcceptInviteHasAccountProps) {
  return (
    <div className="flex flex-col gap-20">
      <InviteSummary preview={preview} mode="has-account" />

      {showAlreadyHasAccountBanner ? (
        <Banner
          tone="info"
          title="You already have an account"
          message={`Sign in to join ${preview.workspaceName}.`}
        />
      ) : null}

      {acceptBanner !== null ? (
        <Banner
          tone={acceptBanner.tone}
          title={acceptBanner.title}
          message={acceptBanner.message}
          role="alert"
        />
      ) : null}

      <GoogleButton returnTo={appPath} disabled={isAccepting} />

      <div className="flex items-center gap-12">
        <div className="h-[1px] flex-1 bg-border-default" />
        <span className="text-small text-text-tertiary">or with email</span>
        <div className="h-[1px] flex-1 bg-border-default" />
      </div>

      <SignInForm
        lockedEmail={preview.email}
        submitLabel="Sign in and join"
        isSubmitting={isAccepting}
        onSignedIn={onSignedIn}
        // Security: only the path is passed on; the invite token stays on this page. After
        // the reset the person opens the invite link from the email again.
        forgotPasswordPath={forgotPasswordPath}
      />
    </div>
  );
}
