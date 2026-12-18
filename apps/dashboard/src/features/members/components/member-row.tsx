import { Avatar } from "../../../shared/ui/avatar.tsx";
import { TableCell, TableRow } from "../../../shared/ui/table.tsx";
import type { WorkspaceRole } from "../../workspaces/index.ts";
import type { MemberSummary } from "../interfaces/members.interfaces.ts";
import { MemberRoleSelect } from "./member-role-select.tsx";

export interface MemberRowProps {
  readonly member: MemberSummary;
  readonly myRole: WorkspaceRole;
  readonly isYou: boolean;
  readonly onSelectRole: (member: MemberSummary, nextRole: WorkspaceRole) => void;
}

function getInitials(displayName: string, email: string): string {
  const source = displayName.trim() || email.trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.charAt(0) ?? ""}${parts[1]?.charAt(0) ?? ""}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase() || "U";
}

const DATE_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

function formatJoinedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return DATE_FORMATTER.format(date);
}

export function MemberRow({ member, myRole, isYou, onSelectRole }: MemberRowProps) {
  return (
    <TableRow>
      <TableCell type="custom">
        <div className="flex items-center gap-8">
          <Avatar size="md" initials={getInitials(member.displayName, member.email)} />
          <div className="flex min-w-0 flex-col gap-2">
            <span className="truncate text-body-medium text-text-primary">
              {member.displayName}
              {isYou ? " (you)" : ""}
            </span>
            <span className="truncate text-small text-text-tertiary">{member.email}</span>
          </div>
        </div>
      </TableCell>
      <TableCell type="custom">
        <MemberRoleSelect
          member={member}
          myRole={myRole}
          isYou={isYou}
          onSelectRole={onSelectRole}
        />
      </TableCell>
      <TableCell type="muted">{formatJoinedDate(member.joinedAt)}</TableCell>
      <TableCell type="custom">{null}</TableCell>
    </TableRow>
  );
}
