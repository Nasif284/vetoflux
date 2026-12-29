import { Link } from "react-router";
import { formatRecentDate } from "../../../shared/lib/format-date.ts";
import { Badge } from "../../../shared/ui/badge.tsx";
import { TableCell, TableRow } from "../../../shared/ui/table.tsx";
import { PROVIDER_LABELS } from "../constants/providers.ts";
import { TRANSPORT_LABELS } from "../constants/transports.ts";
import { KIND_LABELS } from "../constants/upstream-kinds.ts";
import type { IUpstreamSummary } from "../interfaces/upstreams.interfaces.ts";
import { visibleAddress } from "../lib/visible-address.ts";
import { authLabel } from "../messages/credential-label.messages.ts";
import { UpstreamStatusBadge } from "./upstream-status-badge.tsx";

export interface IUpstreamRowProps {
  readonly upstream: IUpstreamSummary;
  readonly path: string;
}

const NONE = "—";

function kindDetail({ provider, transport }: IUpstreamSummary): string | null {
  if (provider !== null) {
    return PROVIDER_LABELS[provider];
  }
  return transport !== null ? TRANSPORT_LABELS[transport] : null;
}

export function UpstreamRow({ upstream, path }: IUpstreamRowProps) {
  const detail = kindDetail(upstream);

  return (
    <TableRow>
      <TableCell type="custom" className="py-12">
        <div className="flex w-full max-w-[236px]">
          <Link to={path} className="truncate text-body-medium text-text-primary hover:underline">
            {upstream.name}
          </Link>
        </div>
      </TableCell>
      <TableCell type="custom" className="py-12">
        <div className="flex flex-col items-start gap-4">
          <Badge label={KIND_LABELS[upstream.kind]} showDot={false} />
          {detail !== null ? <span className="text-small text-text-tertiary">{detail}</span> : null}
        </div>
      </TableCell>
      <TableCell type="custom" className="py-12">
        <div className="flex w-full max-w-[376px] flex-col gap-4">
          <span className="truncate font-mono text-mono-small text-text-primary">
            {upstream.baseUrl !== null ? visibleAddress(upstream.baseUrl) : NONE}
          </span>
          <span className="text-small text-text-tertiary">
            {authLabel(upstream.kind, upstream.authType)}
          </span>
        </div>
      </TableCell>
      <TableCell type="custom" className="py-12">
        <div className="flex">
          <UpstreamStatusBadge status={upstream.status} />
        </div>
      </TableCell>
      <TableCell type="custom" className="py-12">
        <span className="text-body text-text-secondary">
          {upstream.lastSyncedAt !== null ? formatRecentDate(upstream.lastSyncedAt) : NONE}
        </span>
      </TableCell>
    </TableRow>
  );
}
