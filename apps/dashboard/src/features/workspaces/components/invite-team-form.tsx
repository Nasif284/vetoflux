import { useRef, useState } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { IconChevronRight } from "../../../shared/ui/icons/chevron-right.tsx";
import { IconPlus } from "../../../shared/ui/icons/plus.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../shared/ui/table.tsx";
import { Roles } from "../constants/roles.ts";
import {
  useSendTeamInvites,
  type ITeamInviteDraftRow,
} from "../hooks/use-send-team-invites.ts";
import type { InviteRole } from "../interfaces/workspaces.interfaces.ts";
import { validateInviteRowEmails } from "../validators/invite-team.schema.ts";
import { InviteTeamRow } from "./invite-team-row.tsx";

export interface IInviteTeamFormProps {
  readonly workspaceId: string;
  readonly onDone: () => void;
}

const ROLE_CAPABILITIES: readonly {
  readonly capability: string;
  readonly admin: string;
  readonly approver: string;
  readonly viewer: string;
}[] = [
  { capability: "Read every page", admin: "Yes", approver: "Yes", viewer: "Yes" },
  { capability: "Decide approvals in their group", admin: "Yes", approver: "Yes", viewer: "No" },
  { capability: "Agents, keys, upstreams, tools", admin: "Yes", approver: "No", viewer: "No" },
  { capability: "Policies, settings, members", admin: "Yes", approver: "No", viewer: "No" },
  { capability: "Audit exports and integrity checks", admin: "Yes", approver: "No", viewer: "Yes" },
];

export function InviteTeamForm({ workspaceId, onDone }: IInviteTeamFormProps) {
  const nextRowIdRef = useRef(1);
  const submittingRef = useRef(false);
  const [rows, setRows] = useState<readonly ITeamInviteDraftRow[]>([
    { id: "row-1", email: "", role: Roles.VIEWER },
  ]);
  const [sentTotal, setSentTotal] = useState(0);
  const [banner, setBanner] = useState<IDisplayError | null>(null);
  const { isSending, sendRows } = useSendTeamInvites(workspaceId);

  const nonEmptyCount = rows.filter((row) => row.email.trim().length > 0).length;
  const sendLabel =
    nonEmptyCount > 0
      ? `Send ${String(nonEmptyCount)} ${nonEmptyCount === 1 ? "invite" : "invites"}`
      : "Send invites";

  function handleAddRow(): void {
    nextRowIdRef.current += 1;
    setRows((prev) => [
      ...prev,
      { id: `row-${String(nextRowIdRef.current)}`, email: "", role: Roles.VIEWER },
    ]);
  }

  function handleChangeEmail(id: string, email: string): void {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, email, emailError: undefined } : row)),
    );
  }

  function handleChangeRole(id: string, role: InviteRole): void {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, role, roleError: undefined } : row)),
    );
  }

  function handleRemoveRow(id: string): void {
    setRows((prev) => {
      if (prev.length <= 1) {
        return [{ id: prev[0]?.id ?? "row-1", email: "", role: Roles.VIEWER }];
      }
      return prev.filter((row) => row.id !== id);
    });
  }

  async function handleSubmit(event: React.SyntheticEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submittingRef.current || isSending) {
      return;
    }

    const validationErrors = validateInviteRowEmails(rows);
    if (validationErrors.size > 0) {
      setRows((prev) =>
        prev.map((row) => ({
          ...row,
          emailError: validationErrors.get(row.id),
          roleError: undefined,
        })),
      );
      return;
    }

    const toSend = rows.filter((row) => row.email.trim().length > 0);
    if (toSend.length === 0) {
      onDone();
      return;
    }

    submittingRef.current = true;
    setBanner(null);
    try {
      const result = await sendRows(toSend);
      const nextSentTotal = sentTotal + result.sentIds.size;
      const remainingRows = rows
        .filter((row) => row.email.trim().length > 0 && !result.sentIds.has(row.id))
        .map((row) => {
          const rowError = result.rowErrors.get(row.id);
          return {
            ...row,
            emailError: rowError?.field === "email" ? rowError.message : undefined,
            roleError: rowError?.field === "role" ? rowError.message : undefined,
          };
        });

      if (remainingRows.length === 0) {
        onDone();
        return;
      }

      setSentTotal(nextSentTotal);
      setRows(remainingRows);

      if (result.bannerError !== null) {
        setBanner(result.bannerError);
      } else if (nextSentTotal > 0) {
        const failedCount = remainingRows.length;
        setBanner({
          tone: "held",
          title: `${String(nextSentTotal)} ${nextSentTotal === 1 ? "invite" : "invites"} sent`,
          message: `${String(failedCount)} couldn't be sent. Fix it or remove it, then send again.`,
        });
      } else {
        const failedCount = remainingRows.length;
        setBanner({
          tone: "held",
          title: "No invites sent",
          message: `${String(failedCount)} couldn't be sent. Fix it or remove it, then send again.`,
        });
      }
    } finally {
      submittingRef.current = false;
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
      noValidate
      className="flex flex-col gap-24"
    >
      <div className="flex flex-col gap-8">
        <h1 className="text-heading-1 text-text-primary">Invite your team</h1>
        <p className="text-body text-text-secondary">
          Roles apply to the whole workspace. You can change them, or invite more people, from
          Settings → Members.
        </p>
      </div>

      {banner !== null ? (
        <Banner tone={banner.tone} title={banner.title} message={banner.message} />
      ) : null}

      <div className="flex flex-col gap-12">
        {rows.map((row) => (
          <InviteTeamRow
            key={row.id}
            row={row}
            disabled={isSending}
            onChangeEmail={handleChangeEmail}
            onChangeRole={handleChangeRole}
            onRemove={handleRemoveRow}
          />
        ))}
      </div>

      <div>
        <Button
          variant="ghost"
          size="sm"
          icon={<IconPlus size={14} />}
          disabled={isSending}
          onClick={handleAddRow}
        >
          Add another
        </Button>
      </div>

      <Table>
        <TableHead>
          <TableRow>
            <TableHeaderCell>What they can do</TableHeaderCell>
            <TableHeaderCell>Admin</TableHeaderCell>
            <TableHeaderCell>Approver</TableHeaderCell>
            <TableHeaderCell>Viewer</TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {ROLE_CAPABILITIES.map((item) => (
            <TableRow key={item.capability}>
              <TableCell type="strong">{item.capability}</TableCell>
              <TableCell>{item.admin}</TableCell>
              <TableCell>{item.approver}</TableCell>
              <TableCell>{item.viewer}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <p className="text-small text-text-tertiary">
        Invite links work for 7 days. Only the owner can archive the workspace.
      </p>

      <div className="flex w-full items-center gap-12 py-4">
        <div className="flex-1" />
        <Button variant="ghost" disabled={isSending} onClick={onDone}>
          {sentTotal > 0 ? "Continue without it" : "Skip for now"}
        </Button>
        <Button
          type="submit"
          variant="primary"
          icon={<IconChevronRight size={16} />}
          disabled={isSending}
          loading={isSending}
        >
          {sendLabel}
        </Button>
      </div>
    </form>
  );
}
