import { formatDate } from "../../../shared/lib/format-date.ts";
import { Badge } from "../../../shared/ui/badge.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { TableCell, TableRow } from "../../../shared/ui/table.tsx";
import { REVOKE_REASON_LABELS } from "../constants/revoke-reasons.ts";
import type { IAgentKeySummary } from "../interfaces/agents.interfaces.ts";

export interface IAgentKeyRowProps {
  readonly agentKey: IAgentKeySummary;
  readonly canEdit: boolean;
  readonly onRevoke: () => void;
}

const NEVER = "Never";

function KeyStatus({ agentKey }: { readonly agentKey: IAgentKeySummary }) {
  switch (agentKey.state) {
    case "active":
      return <Badge tone="approved" label="Active" />;
    case "expired":
      return <Badge tone="neutral" label="Expired" showDot={false} />;
    case "revoked":
      return (
        <>
          <Badge tone="neutral" label="Revoked" showDot={false} />
          {agentKey.revokedAt !== null ? (
            <span className="text-small text-text-tertiary">
              {formatDate(agentKey.revokedAt)}
              {agentKey.revokeReason !== null
                ? ` · ${REVOKE_REASON_LABELS[agentKey.revokeReason]}`
                : ""}
            </span>
          ) : null}
        </>
      );
  }
}

export function AgentKeyRow({ agentKey, canEdit, onRevoke }: IAgentKeyRowProps) {
  const isActive = agentKey.state === "active";
  const textClasses = `py-12 text-body ${isActive ? "text-text-primary" : "text-text-secondary"}`;
  const shownKey = `${agentKey.keyPrefix}…`;

  return (
    <TableRow>
      <TableCell
        type="custom"
        className={`py-12 font-mono text-mono ${isActive ? "text-text-primary" : "text-text-secondary"}`}
      >
        {shownKey}
      </TableCell>
      <TableCell type="custom" className={textClasses}>
        {agentKey.mode}
      </TableCell>
      <TableCell type="custom" className={textClasses}>
        {formatDate(agentKey.createdAt)}
      </TableCell>
      <TableCell type="custom" className={textClasses}>
        {agentKey.lastUsedAt === null ? NEVER : formatDate(agentKey.lastUsedAt)}
      </TableCell>
      <TableCell type="custom" className={textClasses}>
        {agentKey.expiresAt === null ? NEVER : formatDate(agentKey.expiresAt)}
      </TableCell>
      <TableCell type="custom" className="py-12">
        <div className="flex min-h-control-sm flex-col items-start justify-center gap-4">
          <KeyStatus agentKey={agentKey} />
        </div>
      </TableCell>
      <TableCell type="custom" className="py-12">
        {isActive && canEdit ? (
          <div className="flex">
            <Button
              variant="secondary"
              size="sm"
              ariaLabel={`Revoke ${shownKey}`}
              onClick={onRevoke}
            >
              Revoke
            </Button>
          </div>
        ) : null}
      </TableCell>
    </TableRow>
  );
}
