import { useState } from "react";
import { useSearchParams } from "react-router";
import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../shared/ui/table.tsx";
import { useSession } from "../../auth/index.ts";
import { useCurrentWorkspace } from "../../workspaces/index.ts";
import {
  ChangeRoleDialog,
  type PendingRoleChange,
} from "../components/change-role-dialog.tsx";
import { MembersTable } from "../components/members-table.tsx";
import { RemoveMemberDialog } from "../components/remove-member-dialog.tsx";
import { useChangeMemberRole } from "../hooks/use-change-member-role.ts";
import { useMembers } from "../hooks/use-members.ts";
import { useRemoveMember } from "../hooks/use-remove-member.ts";
import type { MemberSummary } from "../interfaces/members.interfaces.ts";
import {
  mapChangeRoleError,
  mapMembersLoadError,
  mapRemoveMemberError,
} from "../messages/members.messages.ts";
import { parseListPage } from "../validators/list-page.schema.ts";

export function MembersPage() {
  const workspace = useCurrentWorkspace();
  const { state } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parseListPage(searchParams.get("page"));
  const membersQuery = useMembers(workspace.workspaceId, page);
  const changeRoleMutation = useChangeMemberRole(workspace.workspaceId);
  const removeMemberMutation = useRemoveMember(workspace.workspaceId);
  const [pendingRoleChange, setPendingRoleChange] = useState<PendingRoleChange | null>(null);
  const [dialogError, setDialogError] = useState<DisplayError | null>(null);
  const [pendingRemoveMember, setPendingRemoveMember] = useState<MemberSummary | null>(null);
  const [removeDialogError, setRemoveDialogError] = useState<DisplayError | null>(null);

  const currentUserId = state.status === "authenticated" ? state.session.user.id : null;

  function handlePageChange(nextPage: number): void {
    const nextParams = new URLSearchParams(searchParams);
    if (nextPage <= 1) {
      nextParams.delete("page");
    } else {
      nextParams.set("page", String(nextPage));
    }
    setSearchParams(nextParams);
  }

  function handleConfirmRoleChange(pending: PendingRoleChange): void {
    setDialogError(null);
    changeRoleMutation.mutate(
      {
        memberId: pending.member.id,
        role: pending.nextRole,
        version: pending.member.version,
      },
      {
        onSuccess: () => {
          setPendingRoleChange(null);
        },
        onError: (error) => {
          setDialogError(mapChangeRoleError(error));
        },
      },
    );
  }

  function handleConfirmRemoveMember(member: MemberSummary): void {
    setRemoveDialogError(null);
    removeMemberMutation.mutate(member.id, {
      onSuccess: () => {
        setPendingRemoveMember(null);
      },
      onError: (error) => {
        setRemoveDialogError(mapRemoveMemberError(error));
      },
    });
  }

  return (
    <div className="flex flex-col gap-24">
      <div className="flex flex-col gap-4">
        <h1 className="text-heading-1 text-text-primary">Members</h1>
        <p className="text-body text-text-secondary">
          {workspace.name} workspace · changes apply to everyone in it
        </p>
      </div>

      {membersQuery.isPending ? (
        <div aria-label="Loading members">
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Person</TableHeaderCell>
                <TableHeaderCell>Role</TableHeaderCell>
                <TableHeaderCell>Joined</TableHeaderCell>
                <TableHeaderCell>{null}</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {[0, 1, 2, 3].map((row) => (
                <TableRow key={row}>
                  <TableCell>
                    <div className="h-[12px] w-[140px] animate-pulse rounded-sm bg-bg-subtle" />
                  </TableCell>
                  <TableCell>
                    <div className="h-[12px] w-[80px] animate-pulse rounded-sm bg-bg-subtle" />
                  </TableCell>
                  <TableCell>
                    <div className="h-[12px] w-[96px] animate-pulse rounded-sm bg-bg-subtle" />
                  </TableCell>
                  <TableCell>
                    <div className="h-[12px] w-[48px] animate-pulse rounded-sm bg-bg-subtle" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : membersQuery.isError ? (
        (() => {
          const loadError = mapMembersLoadError(membersQuery.error);
          return (
            <Banner
              tone={loadError.tone}
              title={loadError.title}
              message={loadError.message}
              action={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    void membersQuery.refetch();
                  }}
                >
                  Retry
                </Button>
              }
            />
          );
        })()
      ) : (
        <MembersTable
          data={membersQuery.data}
          myRole={workspace.myRole}
          currentUserId={currentUserId}
          onPageChange={handlePageChange}
          onSelectRole={(member, nextRole) => {
            setDialogError(null);
            setPendingRoleChange({ member, nextRole });
          }}
          onRemoveMember={(member) => {
            setRemoveDialogError(null);
            setPendingRemoveMember(member);
          }}
        />
      )}

      <ChangeRoleDialog
        pending={pendingRoleChange}
        isPending={changeRoleMutation.isPending}
        error={dialogError}
        onCancel={() => {
          setDialogError(null);
          setPendingRoleChange(null);
        }}
        onConfirm={handleConfirmRoleChange}
      />

      <RemoveMemberDialog
        member={pendingRemoveMember}
        workspaceName={workspace.name}
        isPending={removeMemberMutation.isPending}
        error={removeDialogError}
        onCancel={() => {
          setRemoveDialogError(null);
          setPendingRemoveMember(null);
        }}
        onConfirm={handleConfirmRemoveMember}
      />
    </div>
  );
}
