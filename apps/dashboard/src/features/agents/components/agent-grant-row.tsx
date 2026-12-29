import { formatDate } from "../../../shared/lib/format-date.ts";
import { Badge } from "../../../shared/ui/badge.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { TableCell, TableRow } from "../../../shared/ui/table.tsx";
import { KIND_LABELS, type UpstreamKind } from "../../upstreams/index.ts";
import type { IAgentGrant } from "../interfaces/agents.interfaces.ts";
import { GrantAccess } from "./grant-access.tsx";

export interface IAgentGrantRowProps {
  readonly grant: IAgentGrant;
  /** Undefined while the upstreams are not loaded; the grant can't be edited before that. */
  readonly kind: UpstreamKind | undefined;
  readonly canEdit: boolean;
  readonly onEdit: () => void;
  readonly onRemove: () => void;
}

export function AgentGrantRow({ grant, kind, canEdit, onEdit, onRemove }: IAgentGrantRowProps) {
  return (
    <TableRow>
      <TableCell type="strong" className="py-12 wrap-anywhere">
        {grant.upstreamName}
      </TableCell>
      <TableCell type="custom" className="py-12">
        {kind !== undefined ? <Badge label={KIND_LABELS[kind]} showDot={false} /> : null}
      </TableCell>
      <TableCell type="custom" className="py-12">
        <GrantAccess grant={grant} kind={kind} />
      </TableCell>
      <TableCell type="muted" className="py-12">
        {formatDate(grant.updatedAt)}
      </TableCell>
      <TableCell type="custom" className="py-12">
        {canEdit ? (
          <div className="flex items-center gap-8">
            <Button
              variant="secondary"
              size="sm"
              disabled={kind === undefined}
              ariaLabel={`Edit the grant for ${grant.upstreamName}`}
              onClick={onEdit}
            >
              Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              ariaLabel={`Remove the grant for ${grant.upstreamName}`}
              onClick={onRemove}
            >
              Remove
            </Button>
          </div>
        ) : null}
      </TableCell>
    </TableRow>
  );
}
