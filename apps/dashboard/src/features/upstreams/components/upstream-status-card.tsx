import { formatDate, formatRecentDate } from "../../../shared/lib/format-date.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Card } from "../../../shared/ui/card.tsx";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import { STATUS_LABELS, UpstreamStatuses } from "../constants/upstream-statuses.ts";
import type { IUpstreamSummary } from "../interfaces/upstreams.interfaces.ts";
import { authLabel } from "../messages/credential-label.messages.ts";
import { DetailRow } from "./detail-row.tsx";

export interface IUpstreamStatusCardProps {
  readonly upstream: IUpstreamSummary;
  readonly canManage: boolean;
  readonly isEnabling: boolean;
  readonly onDisable: () => void;
  readonly onEnable: () => void;
}

function helpText(canManage: boolean, isDisabled: boolean): string {
  if (!canManage) {
    return "Only owners and admins can change this upstream.";
  }
  return isDisabled
    ? "Every call to this upstream is refused. Grants and tools are kept."
    : "Disabling refuses every call to this upstream once the change reaches the gateway. Grants and tools are kept.";
}

export function UpstreamStatusCard({
  upstream,
  canManage,
  isEnabling,
  onDisable,
  onEnable,
}: IUpstreamStatusCardProps) {
  const isDisabled = upstream.status === UpstreamStatuses.DISABLED;

  return (
    <Card title="Status">
      <DetailRow label="Status">{STATUS_LABELS[upstream.status]}</DetailRow>
      {upstream.kind === UpstreamKinds.MCP_REMOTE ? (
        <DetailRow label="Last tool sync">
          {upstream.lastSyncedAt !== null ? formatRecentDate(upstream.lastSyncedAt) : "Never"}
        </DetailRow>
      ) : null}
      <DetailRow label="Authentication">{authLabel(upstream.kind, upstream.authType)}</DetailRow>
      <DetailRow label="Added">{formatDate(upstream.createdAt)}</DetailRow>
      <p className="text-small text-text-secondary">{helpText(canManage, isDisabled)}</p>
      {canManage ? (
        <div className="flex">
          {isDisabled ? (
            <Button variant="secondary" size="sm" loading={isEnabling} onClick={onEnable}>
              Enable upstream
            </Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={onDisable}>
              Disable upstream
            </Button>
          )}
        </div>
      ) : null}
    </Card>
  );
}
