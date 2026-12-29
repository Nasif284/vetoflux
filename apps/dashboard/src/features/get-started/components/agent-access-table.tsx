import { Badge } from "../../../shared/ui/badge.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../shared/ui/table.tsx";
import type { AgentGrant } from "../../agents/index.ts";
import type { UpstreamSummary } from "../../upstreams/index.ts";
import { grantAccessText } from "../lib/grant-access-text.ts";

export interface AgentAccessTableProps {
  readonly grants: readonly AgentGrant[];
  readonly upstreams: readonly UpstreamSummary[];
  /** `grant` is undefined when the agent has none for this upstream. */
  readonly onOpen: (upstream: UpstreamSummary, grant: AgentGrant | undefined) => void;
}

export function AgentAccessTable({ grants, upstreams, onOpen }: AgentAccessTableProps) {
  return (
    <Table>
      <TableHead>
        <TableRow>
          <TableHeaderCell>Upstream</TableHeaderCell>
          <TableHeaderCell className="w-[200px]">Access</TableHeaderCell>
          <TableHeaderCell className="w-[110px]">
            <span className="sr-only">Action</span>
          </TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {upstreams.map((upstream) => {
          const grant = grants.find(({ upstreamId }) => upstreamId === upstream.id);
          const hasGrant = grant !== undefined;
          return (
            <TableRow key={upstream.id}>
              <TableCell type="custom" className="py-12 align-top">
                <span className="font-mono text-mono wrap-anywhere text-text-primary">
                  {upstream.name}
                </span>
              </TableCell>
              <TableCell type="custom" className="py-12 align-top">
                <Badge
                  tone={hasGrant ? "approved" : "neutral"}
                  label={grantAccessText(grant, upstream.kind)}
                  showDot={false}
                />
              </TableCell>
              <TableCell type="custom" className="py-12 align-top">
                <Button
                  variant="secondary"
                  size="sm"
                  ariaLabel={`${hasGrant ? "Edit the grant" : "Set grant"} for ${upstream.name}`}
                  onClick={() => {
                    onOpen(upstream, grant);
                  }}
                >
                  {hasGrant ? "Edit" : "Set grant"}
                </Button>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
