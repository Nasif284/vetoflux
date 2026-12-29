import { Link } from "react-router";
import { IconClockLarge } from "../../../shared/ui/icons/clock-large.tsx";
import { AuthIconHeading } from "./auth-icon-heading.tsx";

export interface IResetLinkProblemProps {
  readonly forgotPasswordPath: string;
}

// One state for a missing, malformed, expired or used link: the API gives one error on purpose.
export function ResetLinkProblem({ forgotPasswordPath }: IResetLinkProblemProps) {
  return (
    <>
      <AuthIconHeading
        icon={<IconClockLarge />}
        tone="held"
        title="This link has expired or was already used"
        subtitle="Reset links work once, for 30 minutes. Ask for a new one and use it straight away."
      />
      <Link
        to={forgotPasswordPath}
        className="inline-flex h-control w-full items-center justify-center rounded-md bg-action-primary px-12 py-8 text-body-medium text-action-on-primary transition-colors hover:bg-action-primary-hover"
      >
        Send a new link
      </Link>
    </>
  );
}
