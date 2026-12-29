import { Pagination } from "../../../shared/ui/pagination.tsx";
import {
  Table,
  TableBody,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../shared/ui/table.tsx";
import type { WorkspaceRole } from "../../workspaces/index.ts";
import type { IMemberSummary, IMembersPageData } from "../interfaces/members.interfaces.ts";
import { MemberRow } from "./member-row.tsx";

export interface IMembersTableProps {
  readonly data: IMembersPageData;
  readonly myRole: WorkspaceRole;
  readonly currentUserId: string | null;
  readonly onPageChange: (page: number) => void;
  readonly onSelectRole: (member: IMemberSummary, nextRole: WorkspaceRole) => void;
  readonly onRemoveMember: (member: IMemberSummary) => void;
}

export function MembersTable({
  data,
  myRole,
  currentUserId,
  onPageChange,
  onSelectRole,
  onRemoveMember,
}: IMembersTableProps) {
  const { items, meta } = data;
  const start = meta.totalItems === 0 ? 0 : (meta.page - 1) * meta.limit + 1;
  const end = Math.min(meta.page * meta.limit, meta.totalItems);

  return (
    <div className="flex flex-col gap-12">
      <Table>
        <TableHead>
          <TableRow>
            <TableHeaderCell className="w-[380px]">Person</TableHeaderCell>
            <TableHeaderCell className="w-[200px]">Role</TableHeaderCell>
            <TableHeaderCell className="w-[276px]">Joined</TableHeaderCell>
            <TableHeaderCell className="w-[276px]">
              <span className="sr-only">Actions</span>
            </TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {items.map((member) => (
            <MemberRow
              key={member.id}
              member={member}
              myRole={myRole}
              isYou={currentUserId !== null && member.userId === currentUserId}
              onSelectRole={onSelectRole}
              onRemoveMember={onRemoveMember}
            />
          ))}
        </TableBody>
      </Table>

      {meta.totalPages > 1 ? (
        <Pagination
          summary={`Showing ${String(start)}–${String(end)} of ${String(meta.totalItems)}`}
          hasPrevious={meta.page > 1}
          hasNext={meta.page < meta.totalPages}
          onPrevious={() => {
            onPageChange(meta.page - 1);
          }}
          onNext={() => {
            onPageChange(meta.page + 1);
          }}
        />
      ) : null}
    </div>
  );
}
