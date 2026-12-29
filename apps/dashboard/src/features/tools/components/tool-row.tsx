import type { ReactNode } from "react";
import { Link } from "react-router";
import { TableCell, TableRow } from "../../../shared/ui/table.tsx";
import { LABEL_SOURCE_LABELS } from "../constants/tool-labels.ts";
import { ToolStatuses } from "../constants/tool-statuses.ts";
import type { IToolSummary } from "../interfaces/tools.interfaces.ts";
import { ToolLabelChips } from "./tool-label-chips.tsx";
import { ToolStatusBadge } from "./tool-status-badge.tsx";

export interface IToolRowProps {
  readonly tool: IToolSummary;
  readonly path: string;
  /** Left out on the page of one upstream. */
  readonly upstreamName?: string;
  /** Left out in the list of all upstreams. */
  readonly lastSeen?: string;
}

function statusDetail({ status, heldReason }: IToolSummary): string | null {
  switch (status) {
    case ToolStatuses.HELD:
      return heldReason === "changed" ? "Changed since it was approved" : "Waiting for review";
    case ToolStatuses.DISABLED:
      return "Turned off for every agent";
    case ToolStatuses.ACTIVE:
      return null;
  }
}

function TextCell({ children }: { readonly children: ReactNode }) {
  return (
    <TableCell type="custom" className="py-12">
      <span className="text-body text-text-secondary">{children}</span>
    </TableCell>
  );
}

export function ToolRow({ tool, path, upstreamName, lastSeen }: IToolRowProps) {
  const detail = statusDetail(tool);

  return (
    <TableRow>
      <TableCell type="custom" className="py-12">
        <Link
          to={path}
          className="font-mono text-mono wrap-anywhere text-text-primary hover:underline"
        >
          {tool.name}
        </Link>
      </TableCell>
      {upstreamName !== undefined ? <TextCell>{upstreamName}</TextCell> : null}
      <TableCell type="custom" className="py-12">
        <ToolLabelChips labels={tool.labels} />
      </TableCell>
      <TableCell type="custom" className="py-12">
        <div className="flex flex-col items-start gap-4">
          <ToolStatusBadge status={tool.status} />
          {detail !== null ? (
            <span className="text-small text-text-secondary">{detail}</span>
          ) : null}
        </div>
      </TableCell>
      <TextCell>{LABEL_SOURCE_LABELS[tool.labelSource]}</TextCell>
      {lastSeen !== undefined ? <TextCell>{lastSeen}</TextCell> : null}
    </TableRow>
  );
}
