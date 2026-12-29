import { Link } from "react-router";
import { IconCheckCircleLarge } from "../../../shared/ui/icons/check-circle-large.tsx";
import { AuthIconHeading } from "./auth-icon-heading.tsx";

export interface IResetPasswordDoneProps {
  readonly loginPath: string;
}

export function ResetPasswordDone({ loginPath }: IResetPasswordDoneProps) {
  return (
    <>
      <AuthIconHeading
        icon={<IconCheckCircleLarge />}
        tone="approved"
        title="Password updated"
        subtitle="You’ve been signed out on other devices. Sign in with your new password."
      />
      <Link
        to={loginPath}
        className="inline-flex h-control w-full items-center justify-center rounded-md bg-action-primary px-12 py-8 text-body-medium text-action-on-primary transition-colors hover:bg-action-primary-hover"
      >
        Back to sign in
      </Link>
    </>
  );
}
