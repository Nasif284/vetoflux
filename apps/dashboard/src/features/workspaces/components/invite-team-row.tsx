import { IconX } from "../../../shared/ui/icons/x.tsx";
import { Select, type ISelectOption } from "../../../shared/ui/select.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { INVITE_ROLE_VALUES, ROLE_LABELS } from "../constants/roles.ts";
import type { ITeamInviteDraftRow } from "../hooks/use-send-team-invites.ts";
import type { InviteRole } from "../interfaces/workspaces.interfaces.ts";

export interface IInviteTeamRowProps {
  readonly row: ITeamInviteDraftRow;
  readonly disabled: boolean;
  readonly onChangeEmail: (id: string, email: string) => void;
  readonly onChangeRole: (id: string, role: InviteRole) => void;
  readonly onRemove: (id: string) => void;
}

const ROLE_OPTIONS: readonly ISelectOption[] = INVITE_ROLE_VALUES.map((role) => ({
  value: role,
  label: ROLE_LABELS[role],
}));

function isInviteRoleValue(value: string): value is InviteRole {
  return INVITE_ROLE_VALUES.some((role) => role === value);
}

export function InviteTeamRow({
  row,
  disabled,
  onChangeEmail,
  onChangeRole,
  onRemove,
}: IInviteTeamRowProps) {
  return (
    <div className="flex w-full items-start gap-12">
      <div className="min-w-0 flex-1">
        <TextField
          id={`invite-email-${row.id}`}
          label="Email"
          type="email"
          placeholder="teammate@company.com"
          value={row.email}
          disabled={disabled}
          error={row.emailError}
          onChange={(event) => {
            onChangeEmail(row.id, event.target.value);
          }}
        />
      </div>
      <div className="w-[150px] shrink-0">
        <Select
          id={`invite-role-${row.id}`}
          label="Role"
          value={row.role}
          disabled={disabled}
          error={row.roleError}
          options={ROLE_OPTIONS}
          onChange={(event) => {
            const next = event.target.value;
            if (isInviteRoleValue(next)) {
              onChangeRole(row.id, next);
            }
          }}
        />
      </div>
      <div className="pt-24">
        <button
          type="button"
          aria-label="Remove invite row"
          disabled={disabled}
          onClick={() => {
            onRemove(row.id);
          }}
          className="flex h-[36px] w-[28px] items-center justify-center rounded-md text-text-secondary transition-colors cursor-pointer hover:bg-bg-muted hover:text-text-primary disabled:opacity-40 disabled:pointer-events-none"
        >
          <IconX size={16} />
        </button>
      </div>
    </div>
  );
}
