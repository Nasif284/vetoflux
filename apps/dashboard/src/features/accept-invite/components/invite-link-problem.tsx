import { Button } from "../../../shared/ui/button.tsx";
import { IconAlert } from "../../../shared/ui/icons/alert.tsx";
import { IconClock } from "../../../shared/ui/icons/clock.tsx";

export interface IInviteLinkProblemProps {
  readonly kind: "expired" | "invalid";
  readonly onGoHome: () => void;
}

export function InviteLinkProblem({ kind, onGoHome }: IInviteLinkProblemProps) {
  const isExpired = kind === "expired";

  return (
    <div className="flex flex-col gap-20">
      <div className="flex h-[48px] w-[48px] items-center justify-center rounded-lg bg-status-held-bg text-status-held">
        {isExpired ? <IconClock size={22} /> : <IconAlert size={22} />}
      </div>
      <div className="flex flex-col gap-8">
        <h1 className="text-heading-1 text-text-primary">
          {isExpired ? "This invite has expired" : "This invite link isn't valid"}
        </h1>
        <p className="text-body text-text-secondary">
          {isExpired
            ? "Invite links work for 7 days. Ask the person who invited you to send a new one."
            : "It may have been used or cancelled already. Ask the person who invited you to send a new invite."}
        </p>
      </div>
      <Button variant="primary" className="w-full" onClick={onGoHome}>
        Go to Vetoflux
      </Button>
    </div>
  );
}
