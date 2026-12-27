import { Badge } from "../../../shared/ui/badge.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { KIND_LABELS } from "../constants/upstream-kinds.ts";
import type { UpstreamSummary } from "../interfaces/upstreams.interfaces.ts";
import { visibleAddress } from "../lib/visible-address.ts";
import { UpstreamStatusBadge } from "./upstream-status-badge.tsx";

export interface UpstreamHeaderProps {
  readonly upstream: UpstreamSummary;
  readonly canManage: boolean;
  readonly onArchive: () => void;
}

export function UpstreamHeader({ upstream, canManage, onArchive }: UpstreamHeaderProps) {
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
      {canManage ? (
        <Button variant="ghost" onClick={onArchive}>
          Archive
        </Button>
      ) : null}
    </div>
  );
}
