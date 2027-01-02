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
    version.publishedBy !== null
      ? (memberNames?.get(version.publishedBy) ?? "Former member")
      : "Former member";
  return `${when} · ${actorName}`;
}

export function VersionsTableHead() {
  return (
    <TableHead>
      <TableRow>
        <TableHeaderCell className="w-[100px]">Version</TableHeaderCell>
        <TableHeaderCell className="w-[160px]">Status</TableHeaderCell>
        <TableHeaderCell className="w-[420px]">Change note</TableHeaderCell>
        <TableHeaderCell className="w-[260px]">Published</TableHeaderCell>
        <TableHeaderCell>
          <span className="sr-only">Action</span>
        </TableHeaderCell>
      </TableRow>
    </TableHead>
  );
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
      <VersionsTableHead />
      <TableBody>
        {versions.map((version) => {
          const isActive = version.status === "published" && version.versionNo === activeVersionNo;
          const isSuperseded =
            version.status === "superseded" || (version.status === "published" && !isActive);
          return (
            <TableRow key={version.id}>
              <TableCell className="py-12">{`v${String(version.versionNo)}`}</TableCell>
              <TableCell className="py-12">{renderStatusBadge(version.status, isActive)}</TableCell>
              <TableCell className="py-12">
                {version.changeNote !== null && version.changeNote !== "" ? (
                  <UntrustedText segments={toVisibleLine(version.changeNote, { format: "text" })} />
                ) : (
                  <span className="text-text-tertiary">—</span>
                )}
              </TableCell>
              <TableCell type="custom" className="py-12 text-body text-text-secondary">
                {formatPublishedCell(version, memberNames)}
              </TableCell>
              <TableCell className="py-12">
                {!canManage ? null : version.status === "draft" ? (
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
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
