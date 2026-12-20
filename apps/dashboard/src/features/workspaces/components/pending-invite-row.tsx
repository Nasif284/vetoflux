import { Button } from "../../../shared/ui/button.tsx";
import { ROLE_LABELS, Roles } from "../constants/roles.ts";
import type { InviteRole, MyInviteSummary } from "../interfaces/workspaces.interfaces.ts";

const EXPIRES_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

function formatRoleWithArticle(role: InviteRole): string {
  const label = ROLE_LABELS[role];
  const article = role === Roles.ADMIN || role === Roles.APPROVER ? "an" : "a";
  return `${article} ${label}`;
}

function formatExpiryDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return EXPIRES_FORMATTER.format(date);
}

export interface PendingInviteRowProps {
  readonly invite: MyInviteSummary;
  readonly isPending: boolean;
  readonly disabled: boolean;
  readonly onAccept: (invite: MyInviteSummary) => void;
}

export function PendingInviteRow({
  invite,
  isPending,
  disabled,
  onAccept,
}: PendingInviteRowProps) {
  const rolePhrase = formatRoleWithArticle(invite.role);
  const expiry = formatExpiryDate(invite.expiresAt);
  const inviteLine =
    invite.inviterDisplayName !== null
      ? `${invite.inviterDisplayName} invited you as ${rolePhrase}`
      : `Invited as ${rolePhrase}`;
  const subtitle = expiry !== "" ? `${inviteLine} · expires ${expiry}` : inviteLine;

  return (
    <div className="flex min-h-[72px] items-center justify-between gap-16 rounded-lg border border-border-default bg-bg-page px-16 py-16">
      <div className="flex min-w-0 flex-col gap-2">
        <span className="truncate text-body-medium text-text-primary">{invite.workspaceName}</span>
        <span className="truncate text-small text-text-secondary">{subtitle}</span>
      </div>
      <Button
        variant="primary"
        size="sm"
        ariaLabel={`Accept ${invite.workspaceName}`}
        disabled={disabled}
        loading={isPending}
        onClick={() => {
          onAccept(invite);
        }}
      >
        Accept
      </Button>
    </div>
  );
}
