import { formatDate, formatTime } from "../../../shared/lib/format-date.ts";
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
import { toVisibleLine, UntrustedText } from "../../tools/index.ts";
import type { IPolicyVersionSummary } from "../interfaces/policies.interfaces.ts";

export interface IVersionsTableProps {
  readonly versions: readonly IPolicyVersionSummary[];
  readonly activeVersionNo: number | null;
  readonly hasDraft: boolean;
  readonly canManage: boolean;
  readonly isStartingDraft: boolean;
  readonly memberNames: ReadonlyMap<string, string> | undefined;
  readonly onOpenDraft: () => void;
  readonly onStartDraftFrom: (versionNo: number) => void;
}

function renderStatusBadge(status: IPolicyVersionSummary["status"], isActive: boolean) {
  if (status === "draft") {
    return <Badge tone="info" label="Draft" showDot={false} />;
  }
  if (status === "discarded") {
    return <Badge tone="neutral" label="Discarded" showDot={false} />;
  }
  if (isActive) {
    return <Badge tone="approved" label="Active" showDot={true} />;
  }
  return <Badge tone="neutral" label="Superseded" showDot={false} />;
}

function formatPublishedCell(
  version: IPolicyVersionSummary,
  memberNames: ReadonlyMap<string, string> | undefined,
): string {
  if (version.publishedAt === null) {
    return "—";
  }
  const datePart = formatDate(version.publishedAt);
  const timePart = formatTime(new Date(version.publishedAt));
  const when = datePart !== "" ? `${datePart}, ${timePart}` : timePart;
  const actorName =
    version.publishedBy !== null ? (memberNames?.get(version.publishedBy) ?? "Former member") : "Former member";
  return `${when} · ${actorName}`;
}

export function VersionsTable({
  versions,
  activeVersionNo,
  hasDraft,
  canManage,
  isStartingDraft,
  memberNames,
  onOpenDraft,
  onStartDraftFrom,
}: IVersionsTableProps) {
  return (
    <Table>
      <TableHead>
        <TableRow>
          <TableHeaderCell className="w-[100px]">Version</TableHeaderCell>
          <TableHeaderCell className="w-[140px]">Status</TableHeaderCell>
          <TableHeaderCell>Change note</TableHeaderCell>
          <TableHeaderCell className="w-[260px]">Published</TableHeaderCell>
          {canManage ? (
            <TableHeaderCell className="w-[180px]">
              <span className="sr-only">Action</span>
            </TableHeaderCell>
          ) : null}
        </TableRow>
      </TableHead>
      <TableBody>
        {versions.map((version) => {
          const isActive = version.status === "published" && version.versionNo === activeVersionNo;
          const isSuperseded =
            version.status === "superseded" || (version.status === "published" && !isActive);
          return (
            <TableRow key={version.id}>
              <TableCell className="font-mono text-small-medium text-text-primary">
                {`v${String(version.versionNo)}`}
              </TableCell>
              <TableCell>{renderStatusBadge(version.status, isActive)}</TableCell>
              <TableCell className="text-body text-text-primary">
                {version.changeNote !== null && version.changeNote !== "" ? (
                  <UntrustedText segments={toVisibleLine(version.changeNote, { format: "text" })} />
                ) : (
                  <span className="text-text-tertiary">—</span>
                )}
              </TableCell>
              <TableCell className="text-small text-text-secondary">
                {formatPublishedCell(version, memberNames)}
              </TableCell>
              {canManage ? (
                <TableCell className="text-right">
                  {version.status === "draft" ? (
                    <Button variant="secondary" size="sm" onClick={onOpenDraft}>
                      Open draft
                    </Button>
                  ) : isSuperseded && !hasDraft ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isStartingDraft}
                      onClick={() => {
                        onStartDraftFrom(version.versionNo);
                      }}
                    >
                      {`Start draft from v${String(version.versionNo)}`}
                    </Button>
                  ) : null}
                </TableCell>
              ) : null}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
