import { Button } from "../../../shared/ui/button.tsx";
import { IconCheckCircleLarge } from "../../../shared/ui/icons/check-circle-large.tsx";
import { AuthIconHeading } from "./auth-icon-heading.tsx";

export interface ResetPasswordDoneProps {
  readonly onSignIn: () => void;
}

export function ResetPasswordDone({ onSignIn }: ResetPasswordDoneProps) {
  return (
    <>
      <AuthIconHeading
        icon={<IconCheckCircleLarge />}
        tone="approved"
        title="Password updated"
        subtitle="You’ve been signed out on other devices. Sign in with your new password."
      />
      <Button variant="primary" className="w-full" onClick={onSignIn}>
        Back to sign in
      </Button>
    </>
  );
}
