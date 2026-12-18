import { Select, type SelectOption } from "../../../shared/ui/select.tsx";
import {
  ROLE_LABELS,
  ROLE_VALUES,
  rolesICanAssign,
  type WorkspaceRole,
} from "../../workspaces/index.ts";
import type { MemberSummary } from "../interfaces/members.interfaces.ts";

export interface MemberRoleSelectProps {
  readonly member: MemberSummary;
  readonly myRole: WorkspaceRole;
  readonly isYou: boolean;
  readonly disabled?: boolean;
  readonly onSelectRole: (member: MemberSummary, nextRole: WorkspaceRole) => void;
}

function isWorkspaceRoleValue(value: string): value is WorkspaceRole {
  return ROLE_VALUES.some((role) => role === value);
}

export function MemberRoleSelect({
  member,
  myRole,
  isYou,
  disabled = false,
  onSelectRole,
}: MemberRoleSelectProps) {
  const assignable = rolesICanAssign(myRole, member.role);

  if (isYou || assignable.length === 0) {
    return <span className="text-small text-text-secondary">{ROLE_LABELS[member.role]}</span>;
  }

  const options: readonly SelectOption[] = assignable.map((role) => ({
    value: role,
    label: ROLE_LABELS[role],
  }));

  return (
    <Select
      id={`member-role-${member.id}`}
      ariaLabel={`Role for ${member.displayName}`}
      size="sm"
      value={member.role}
      disabled={disabled}
      options={options}
      onChange={(event) => {
        const nextRole = event.target.value;
        if (isWorkspaceRoleValue(nextRole) && nextRole !== member.role) {
          onSelectRole(member, nextRole);
        }
      }}
    />
  );
}
