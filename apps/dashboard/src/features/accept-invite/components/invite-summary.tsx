import { Badge } from "../../../shared/ui/badge.tsx";
import { ROLE_LABELS } from "../../workspaces/index.ts";
import type { InvitePreviewSummary, InviteRole } from "../interfaces/accept-invite.interfaces.ts";

const ROLE_DESCRIPTIONS: Record<InviteRole, string> = {
  admin: "Agents, upstreams, rules, settings and members",
  approver: "Decides approvals in the groups they're added to",
  viewer: "Reads everything; can export the audit log",
};

const EXPIRES_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

function formatRolePhrase(role: InviteRole): string {
  const article = role === "admin" || role === "approver" ? "an" : "a";
  return `${article} ${ROLE_LABELS[role]}`;
}

function formatExpiry(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return EXPIRES_FORMATTER.format(date);
}

export interface InviteSummaryProps {
  readonly preview: InvitePreviewSummary;
  readonly mode: "new-account" | "has-account" | "signed-in";
}

export function InviteSummary({ preview, mode }: InviteSummaryProps) {
  const rolePhrase = formatRolePhrase(preview.role);
  const expiry = formatExpiry(preview.expiresAt);
  const inviter = preview.inviterDisplayName;

  let subtitle: string;
  if (mode === "signed-in") {
    subtitle =
      inviter !== null
        ? `${inviter} invited you as ${rolePhrase}. You're signed in as ${preview.email}.`
        : `You're invited as ${rolePhrase}. You're signed in as ${preview.email}.`;
  } else if (mode === "has-account") {
    subtitle =
      inviter !== null
        ? `${inviter} invited ${preview.email} as ${rolePhrase}. You already have an account: sign in to join.`
        : `You're invited (${preview.email}) as ${rolePhrase}. You already have an account: sign in to join.`;
  } else {
    const expiryPart = expiry !== "" ? ` The invite works until ${expiry}.` : "";
    subtitle =
      inviter !== null
        ? `${inviter} invited ${preview.email} as ${rolePhrase}.${expiryPart}`
        : `You're invited (${preview.email}) as ${rolePhrase}.${expiryPart}`;
  }

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-8">
        <h1 className="text-heading-1 text-text-primary">Join {preview.workspaceName}</h1>
        <p className="text-body text-text-secondary">{subtitle}</p>
      </div>
      <div className="flex items-center gap-8">
        <Badge tone="neutral" label={ROLE_LABELS[preview.role]} />
        <span className="text-small text-text-secondary">{ROLE_DESCRIPTIONS[preview.role]}</span>
      </div>
    </div>
  );
}
