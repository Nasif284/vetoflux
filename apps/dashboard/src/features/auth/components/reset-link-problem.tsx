import { Button } from "../../../shared/ui/button.tsx";
import { IconClockLarge } from "../../../shared/ui/icons/clock-large.tsx";
import { AuthIconHeading } from "./auth-icon-heading.tsx";

export interface ResetLinkProblemProps {
  readonly onSendNewLink: () => void;
}

// One state for a missing, malformed, expired or used link: the API gives one error on purpose.
export function ResetLinkProblem({ onSendNewLink }: ResetLinkProblemProps) {
  return (
    <>
      <AuthIconHeading
        icon={<IconClockLarge />}
        tone="held"
        title="This link has expired or was already used"
        subtitle="Reset links work once, for 30 minutes. Ask for a new one and use it straight away."
      />
      <Button variant="primary" className="w-full" onClick={onSendNewLink}>
        Send a new link
      </Button>
    </>
  );
}
