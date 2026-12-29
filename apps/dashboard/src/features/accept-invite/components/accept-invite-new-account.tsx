import { GoogleButton, InviteSignUpForm } from "../../auth/index.ts";
import type { IInvitePreviewSummary } from "../interfaces/accept-invite.interfaces.ts";
import { InviteSummary } from "./invite-summary.tsx";

export interface IAcceptInviteNewAccountProps {
  readonly token: string;
  readonly preview: IInvitePreviewSummary;
  readonly appPath: string;
  readonly onSignedUp: () => void;
  readonly onProblem: (kind: "conflict" | "expired" | "invalid") => void;
}

export function AcceptInviteNewAccount({
  token,
  preview,
  appPath,
  onSignedUp,
  onProblem,
}: IAcceptInviteNewAccountProps) {
  return (
    <div className="flex flex-col gap-20 pb-16">
      <InviteSummary preview={preview} mode="new-account" />

      <GoogleButton returnTo={appPath} />

      <div className="flex items-center gap-12">
        <div className="h-[1px] flex-1 bg-border-default" />
        <span className="text-small text-text-tertiary">or with email</span>
        <div className="h-[1px] flex-1 bg-border-default" />
      </div>

      <InviteSignUpForm
        token={token}
        email={preview.email}
        onSignedUp={onSignedUp}
        onProblem={onProblem}
      />
    </div>
  );
}
