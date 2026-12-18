import { useState } from "react";
import { useSearchParams } from "react-router";
import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Spinner } from "../../../shared/ui/spinner.tsx";
import { useSession } from "../../auth/index.ts";
import { useCurrentWorkspace } from "../../workspaces/index.ts";
import {
  ChangeRoleDialog,
  type PendingRoleChange,
} from "../components/change-role-dialog.tsx";
import { MembersTable } from "../components/members-table.tsx";
import { useChangeMemberRole } from "../hooks/use-change-member-role.ts";
import { useMembers } from "../hooks/use-members.ts";
import { mapChangeRoleError, mapMembersLoadError } from "../messages/members.messages.ts";
import { parseListPage } from "../validators/list-page.schema.ts";

export function MembersPage() {
  const workspace = useCurrentWorkspace();
  const { state } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parseListPage(searchParams.get("page"));
  const membersQuery = useMembers(workspace.workspaceId, page);
  const changeRoleMutation = useChangeMemberRole(workspace.workspaceId);
  const [pendingRoleChange, setPendingRoleChange] = useState<PendingRoleChange | null>(null);
  const [actionBanner, setActionBanner] = useState<DisplayError | null>(null);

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
    setActionBanner(null);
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
          setPendingRoleChange(null);
          setActionBanner(mapChangeRoleError(error));
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-24">
      <div className="flex flex-col gap-4">
        <h1 className="text-heading-1 text-text-primary">Members</h1>
        <p className="text-body text-text-secondary">
          {workspace.name} workspace · changes apply to everyone in it
        </p>
      </div>

      {actionBanner !== null ? (
        <Banner
          tone={actionBanner.tone}
          title={actionBanner.title}
          message={actionBanner.message}
        />
      ) : null}

      {membersQuery.isPending ? (
        <div className="flex items-center gap-8 py-16 text-body text-text-secondary">
          <Spinner size="md" />
          <span>Loading members…</span>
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
            setActionBanner(null);
            setPendingRoleChange({ member, nextRole });
          }}
        />
      )}

      <ChangeRoleDialog
        pending={pendingRoleChange}
        isPending={changeRoleMutation.isPending}
        onCancel={() => {
          setPendingRoleChange(null);
        }}
        onConfirm={handleConfirmRoleChange}
      />
    </div>
  );
}
