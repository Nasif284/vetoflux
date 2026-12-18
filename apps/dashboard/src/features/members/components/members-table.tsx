import { Pagination } from "../../../shared/ui/pagination.tsx";
import {
  Table,
  TableBody,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../shared/ui/table.tsx";
import type { MembersPageData } from "../interfaces/members.interfaces.ts";
import { MemberRow } from "./member-row.tsx";

export interface MembersTableProps {
  readonly data: MembersPageData;
  readonly currentUserId: string | null;
  readonly onPageChange: (page: number) => void;
}

export function MembersTable({ data, currentUserId, onPageChange }: MembersTableProps) {
  const { items, meta } = data;
  const start = meta.totalItems === 0 ? 0 : (meta.page - 1) * meta.limit + 1;
  const end = Math.min(meta.page * meta.limit, meta.totalItems);

  return (
    <div className="flex flex-col gap-12">
      <div className="flex items-center justify-between gap-12">
        <div className="flex flex-col gap-2">
          <h2 className="text-heading-3 text-text-primary">
            {meta.totalItems} {meta.totalItems === 1 ? "member" : "members"}
          </h2>
          <p className="text-small text-text-secondary">
            Roles apply to the whole workspace. There is always at least one owner.
          </p>
        </div>
      </div>

      <Table>
        <TableHead>
          <TableRow>
            <TableHeaderCell>Person</TableHeaderCell>
            <TableHeaderCell>Role</TableHeaderCell>
            <TableHeaderCell>Joined</TableHeaderCell>
            <TableHeaderCell>
              <span className="sr-only">Actions</span>
            </TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {items.map((member) => (
            <MemberRow
              key={member.id}
              member={member}
              isYou={currentUserId !== null && member.userId === currentUserId}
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
