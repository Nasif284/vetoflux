import { Badge } from "../../../shared/ui/badge.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { IconRefresh } from "../../../shared/ui/icons/refresh.tsx";
import { KIND_LABELS } from "../constants/upstream-kinds.ts";
import type { IUpstreamSummary } from "../interfaces/upstreams.interfaces.ts";
import { visibleAddress } from "../lib/visible-address.ts";
import { UpstreamStatusBadge } from "./upstream-status-badge.tsx";

export interface IUpstreamHeaderProps {
  readonly upstream: IUpstreamSummary;
  readonly canManage: boolean;
  readonly isSyncing: boolean;
  /** Left out when this upstream can't be synced, or not by this member. */
  readonly onSync?: () => void;
  readonly onArchive: () => void;
}

export function UpstreamHeader({
  upstream,
  canManage,
  isSyncing,
  onSync,
  onArchive,
}: IUpstreamHeaderProps) {
  return (
    <div className="flex w-full items-end gap-16">
      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <div className="flex items-center gap-8">
          <h1 className="truncate text-heading-1 text-text-primary">{upstream.name}</h1>
          <Badge label={KIND_LABELS[upstream.kind]} showDot={false} />
          <UpstreamStatusBadge status={upstream.status} />
        </div>
        <p className="text-body wrap-anywhere text-text-secondary">
          {upstream.baseUrl !== null
            ? visibleAddress(upstream.baseUrl)
            : "stdio · runs next to your agent through the wrapper"}
        </p>
      </div>
      {onSync !== undefined ? (
        <Button
          variant="secondary"
          icon={<IconRefresh size={16} />}
          disabled={isSyncing}
          onClick={onSync}
        >
          {isSyncing ? "Syncing…" : "Sync tools now"}
        </Button>
      ) : null}
      {canManage ? (
        <Button variant="ghost" onClick={onArchive}>
          Archive
        </Button>
      ) : null}
    </div>
  );
}
