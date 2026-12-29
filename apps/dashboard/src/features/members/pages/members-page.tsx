import { useId, useState } from "react";
import { useSearchParams } from "react-router";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { IconPlus } from "../../../shared/ui/icons/plus.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../shared/ui/table.tsx";
import { useSession } from "../../auth/index.ts";
import { canManageMembers, useCurrentWorkspace, WorkspacePage } from "../../workspaces/index.ts";
import { CancelInviteDialog } from "../components/cancel-invite-dialog.tsx";
import { ChangeRoleDialog, type IPendingRoleChange } from "../components/change-role-dialog.tsx";
import {
  InviteTeammateDialog,
  type IInviteFieldError,
} from "../components/invite-teammate-dialog.tsx";
import { MembersTable } from "../components/members-table.tsx";
import { PendingInvitesSection } from "../components/pending-invites-section.tsx";
import { RemoveMemberDialog } from "../components/remove-member-dialog.tsx";
import { useCancelInvite } from "../hooks/use-cancel-invite.ts";
import { useChangeMemberRole } from "../hooks/use-change-member-role.ts";
import { useCreateInvite } from "../hooks/use-create-invite.ts";
import { useInvites } from "../hooks/use-invites.ts";
import { useMembers } from "../hooks/use-members.ts";
import { useRemoveMember } from "../hooks/use-remove-member.ts";
import type {
  ICreateMemberInviteInput,
  IInviteSummary,
  IMemberSummary,
} from "../interfaces/members.interfaces.ts";
import {
  mapCancelInviteError,
  mapChangeRoleError,
  mapCreateInviteError,
  mapInvitesLoadError,
  mapMembersLoadError,
  mapRemoveMemberError,
} from "../messages/members.messages.ts";
import { parseListPage } from "../../../shared/validators/list-page.schema.ts";

export function MembersPage() {
  const workspace = useCurrentWorkspace();
  const { state } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parseListPage(searchParams.get("page"));
  const invitesPage = parseListPage(searchParams.get("invitesPage"));
  const canManage = canManageMembers(workspace.myRole);
  const membersQuery = useMembers(workspace.workspaceId, page);
  const invitesQuery = useInvites(workspace.workspaceId, invitesPage, canManage);
  const changeRoleMutation = useChangeMemberRole(workspace.workspaceId);
  const removeMemberMutation = useRemoveMember(workspace.workspaceId);
  const createInviteMutation = useCreateInvite(workspace.workspaceId);
  const cancelInviteMutation = useCancelInvite(workspace.workspaceId);
  const [pendingRoleChange, setPendingRoleChange] = useState<IPendingRoleChange | null>(null);
  const [dialogError, setDialogError] = useState<IDisplayError | null>(null);
  const [pendingRemoveMember, setPendingRemoveMember] = useState<IMemberSummary | null>(null);
  const [removeDialogError, setRemoveDialogError] = useState<IDisplayError | null>(null);
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
  const [inviteDialogError, setInviteDialogError] = useState<IDisplayError | null>(null);
  const [inviteFieldError, setInviteFieldError] = useState<IInviteFieldError | null>(null);
  const [pendingCancelInvite, setPendingCancelInvite] = useState<IInviteSummary | null>(null);
  const [cancelInviteError, setCancelInviteError] = useState<IDisplayError | null>(null);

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

  function handleInvitesPageChange(nextPage: number): void {
    const nextParams = new URLSearchParams(searchParams);
    if (nextPage <= 1) {
      nextParams.delete("invitesPage");
    } else {
      nextParams.set("invitesPage", String(nextPage));
    }
    setSearchParams(nextParams);
  }

  function handleConfirmRoleChange(pending: IPendingRoleChange): void {
    if (pending.member.role === pending.nextRole) {
      setDialogError(null);
      setPendingRoleChange(null);
      return;
    }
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

  function handleConfirmRemoveMember(member: IMemberSummary): void {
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

  function handleCreateInvite(input: ICreateMemberInviteInput): void {
    setInviteDialogError(null);
    setInviteFieldError(null);
    createInviteMutation.mutate(input, {
      onSuccess: () => {
        setInviteDialogOpen(false);
      },
      onError: (error) => {
        const mapped = mapCreateInviteError(error);
        if (mapped.kind === "field") {
          setInviteFieldError({ field: mapped.field, message: mapped.message });
        } else {
          setInviteDialogError(mapped.banner);
        }
      },
    });
  }

  function handleConfirmCancelInvite(invite: IInviteSummary): void {
    setCancelInviteError(null);
    cancelInviteMutation.mutate(invite.id, {
      onSuccess: () => {
        setPendingCancelInvite(null);
      },
      onError: (error) => {
        setCancelInviteError(mapCancelInviteError(error));
      },
    });
  }

  const resolvedPendingRoleChange: IPendingRoleChange | null =
    pendingRoleChange === null
      ? null
      : {
          ...pendingRoleChange,
          member:
            membersQuery.data?.items.find((item) => item.id === pendingRoleChange.member.id) ??
            pendingRoleChange.member,
        };

  const effectivePendingRoleChange: IPendingRoleChange | null =
    resolvedPendingRoleChange !== null &&
    resolvedPendingRoleChange.member.role === resolvedPendingRoleChange.nextRole
      ? null
      : resolvedPendingRoleChange;

  const membersCount = membersQuery.data?.meta.totalItems ?? membersQuery.data?.items.length ?? 0;
  const membersTabId = useId();
  const membersPanelId = useId();

  return (
    <WorkspacePage breadcrumb={{ section: "Settings", current: "Members" }}>
      <div className="flex flex-col gap-24">
        <div className="flex flex-col gap-24">
          <div className="flex flex-col gap-4">
            <h1 className="text-heading-1 text-text-primary">Settings</h1>
            <p className="text-body text-text-secondary">
              {workspace.name} workspace · changes apply to everyone in it
            </p>
          </div>

          <div className="flex items-center border-b border-border-default" role="tablist">
            <button
              type="button"
              id={membersTabId}
              role="tab"
              aria-selected="true"
              aria-controls={membersPanelId}
              className="border-b-2 border-text-primary pb-8 text-body-medium text-text-primary cursor-pointer"
            >
              Members
            </button>
          </div>
        </div>

        <div
          id={membersPanelId}
          role="tabpanel"
          aria-labelledby={membersTabId}
          className="flex flex-col gap-24"
        >
          <div className="flex items-start justify-between gap-16">
            <div className="flex flex-col gap-2">
              <h2 className="text-heading-3 text-text-primary">
                {membersQuery.isPending || membersQuery.isError
                  ? "Members"
                  : `${String(membersCount)} ${membersCount === 1 ? "member" : "members"}`}
              </h2>
              <p className="text-small text-text-secondary">
                Roles apply to the whole workspace. There is always at least one owner.
              </p>
            </div>
            {canManage ? (
              <Button
                variant="primary"
                icon={<IconPlus size={16} />}
                onClick={() => {
                  setInviteDialogError(null);
                  setInviteFieldError(null);
                  setInviteDialogOpen(true);
                }}
              >
                Invite teammate
              </Button>
            ) : null}
          </div>

          {membersQuery.isPending ? (
            <div aria-label="Loading members">
              <Table>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell className="w-[380px]">Person</TableHeaderCell>
                    <TableHeaderCell className="w-[200px]">Role</TableHeaderCell>
                    <TableHeaderCell className="w-[276px]">Joined</TableHeaderCell>
                    <TableHeaderCell className="w-[276px]">{null}</TableHeaderCell>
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

          {canManage ? (
            <PendingInvitesSection
              isPending={invitesQuery.isPending}
              isError={invitesQuery.isError}
              error={invitesQuery.isError ? mapInvitesLoadError(invitesQuery.error) : null}
              data={invitesQuery.data}
              onPageChange={handleInvitesPageChange}
              onRetry={() => {
                void invitesQuery.refetch();
              }}
              onCancelInvite={(invite) => {
                setCancelInviteError(null);
                setPendingCancelInvite(invite);
              }}
            />
          ) : null}
        </div>

        <ChangeRoleDialog
          pending={effectivePendingRoleChange}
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

        {inviteDialogOpen ? (
          <InviteTeammateDialog
            isPending={createInviteMutation.isPending}
            submitError={inviteDialogError}
            fieldError={inviteFieldError}
            onClose={() => {
              setInviteDialogError(null);
              setInviteFieldError(null);
              setInviteDialogOpen(false);
            }}
            onSubmit={handleCreateInvite}
          />
        ) : null}

        <CancelInviteDialog
          invite={pendingCancelInvite}
          isPending={cancelInviteMutation.isPending}
          error={cancelInviteError}
          onKeep={() => {
            setCancelInviteError(null);
            setPendingCancelInvite(null);
          }}
          onConfirm={handleConfirmCancelInvite}
        />
      </div>
    </WorkspacePage>
  );
}
