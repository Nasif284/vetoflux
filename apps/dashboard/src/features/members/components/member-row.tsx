import { getInitials } from "../../../shared/lib/initials.ts";
import { Avatar } from "../../../shared/ui/avatar.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { TableCell, TableRow } from "../../../shared/ui/table.tsx";
import { canRemove, type WorkspaceRole } from "../../workspaces/index.ts";
import type { IMemberSummary } from "../interfaces/members.interfaces.ts";
import { MemberRoleSelect } from "./member-role-select.tsx";

export interface IMemberRowProps {
  readonly member: IMemberSummary;
  readonly myRole: WorkspaceRole;
  readonly isYou: boolean;
  readonly onSelectRole: (member: IMemberSummary, nextRole: WorkspaceRole) => void;
  readonly onRemoveMember: (member: IMemberSummary) => void;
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

function formatJoinedSummary(member: IMemberSummary): string {
  const date = formatJoinedDate(member.joinedAt);
  if (member.invitedBy === null) {
    return date !== "" ? `${date} · created the workspace` : "Created the workspace";
  }
  const inviter =
    member.invitedBy.displayName !== null ? member.invitedBy.displayName : "a former member";
  return date !== "" ? `${date} · invited by ${inviter}` : `Invited by ${inviter}`;
}

export function MemberRow({ member, myRole, isYou, onSelectRole, onRemoveMember }: IMemberRowProps) {
  const showRemove = !isYou && canRemove(myRole, member.role);

  return (
    <TableRow>
      <TableCell type="custom" className="py-12">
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
      <TableCell type="custom" className="py-12">
        <MemberRoleSelect
          member={member}
          myRole={myRole}
          isYou={isYou}
          onSelectRole={onSelectRole}
        />
      </TableCell>
      <TableCell type="muted" className="py-12">{formatJoinedSummary(member)}</TableCell>
      <TableCell type="custom" className="py-12">
        {showRemove ? (
          <Button
            variant="ghost"
            size="sm"
            ariaLabel={`Remove ${member.displayName}`}
            onClick={() => {
              onRemoveMember(member);
            }}
          >
            Remove
          </Button>
        ) : null}
      </TableCell>
    </TableRow>
  );
}
