import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Pagination } from "../../../shared/ui/pagination.tsx";
import { parseListPage } from "../../../shared/validators/list-page.schema.ts";
import { OnboardingLayout } from "../components/onboarding-layout.tsx";
import { PendingInviteRow } from "../components/pending-invite-row.tsx";
import { workspacesQueryKeys } from "../hooks/query-keys.ts";
import { useAcceptMyInvite } from "../hooks/use-accept-my-invite.ts";
import { useMe } from "../hooks/use-me.ts";
import { useMyInvites } from "../hooks/use-my-invites.ts";
import type { MeSummary, MyInviteSummary } from "../interfaces/workspaces.interfaces.ts";
import {
  mapAcceptMyInviteError,
  mapMyInvitesLoadError,
  mapWorkspacesLoadError,
} from "../messages/workspaces.messages.ts";

export interface JoinWorkspacePageProps {
  readonly appPath: string;
  readonly newWorkspacePath: string;
  readonly buildMembersPath: (slug: string) => string;
}

export function JoinWorkspacePage({
  appPath,
  newWorkspacePath,
  buildMembersPath,
}: JoinWorkspacePageProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parseListPage(searchParams.get("page"));
  const meQuery = useMe();
  const hasWorkspaces = meQuery.data !== undefined && meQuery.data.workspaces.length > 0;
  const myInvitesQuery = useMyInvites(page, meQuery.data !== undefined && !hasWorkspaces);
  const acceptMutation = useAcceptMyInvite();
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [acceptBanner, setAcceptBanner] = useState<DisplayError | null>(null);
  const isAcceptActiveOrDone =
    acceptingId !== null || acceptMutation.isPending || acceptMutation.isSuccess;

  if (hasWorkspaces && !isAcceptActiveOrDone) {
    return <Navigate to={appPath} replace />;
  }

  if (
    !isAcceptActiveOrDone &&
    !meQuery.isPending &&
    !meQuery.isError &&
    !myInvitesQuery.isPending &&
    !myInvitesQuery.isError &&
    myInvitesQuery.data.items.length === 0 &&
    page === 1
  ) {
    return <Navigate to={newWorkspacePath} replace />;
  }

  function handlePageChange(nextPage: number): void {
    const nextParams = new URLSearchParams(searchParams);
    if (nextPage <= 1) {
      nextParams.delete("page");
    } else {
      nextParams.set("page", String(nextPage));
    }
    setSearchParams(nextParams);
  }

  async function handleAccept(invite: MyInviteSummary): Promise<void> {
    setAcceptBanner(null);
    setAcceptingId(invite.id);
    try {
      const accepted = await acceptMutation.mutateAsync(invite.id);
      const freshMe = queryClient.getQueryData<MeSummary>(workspacesQueryKeys.me);
      const matched = freshMe?.workspaces.find((ws) => ws.id === accepted.workspaceId);
      if (matched !== undefined) {
        void navigate(buildMembersPath(matched.slug), { replace: true });
      } else {
        void navigate(appPath, { replace: true });
      }
    } catch (error) {
      setAcceptBanner(mapAcceptMyInviteError(error));
    } finally {
      setAcceptingId(null);
    }
  }

  return (
    <OnboardingLayout>
      <div className="flex flex-col gap-24">
        <div className="flex flex-col gap-8">
          <h1 className="text-heading-1 text-text-primary">You&apos;ve been invited</h1>
          <p className="text-body text-text-secondary">
            Join your team&apos;s workspace, or create your own.
          </p>
        </div>

        {acceptBanner !== null ? (
          <Banner
            tone={acceptBanner.tone}
            title={acceptBanner.title}
            message={acceptBanner.message}
          />
        ) : null}

        {meQuery.isPending ? (
          <div className="flex flex-col gap-12" aria-label="Loading invites">
            {[0, 1].map((row) => (
              <div
                key={row}
                className="flex min-h-[72px] flex-col justify-center gap-8 rounded-lg border border-border-default bg-bg-page px-16 py-16"
              >
                <div className="h-[16px] w-[180px] animate-pulse rounded-sm bg-bg-muted" />
                <div className="h-[14px] w-[300px] animate-pulse rounded-sm bg-bg-muted" />
              </div>
            ))}
          </div>
        ) : meQuery.isError ? (
          (() => {
            const loadError = mapWorkspacesLoadError(meQuery.error);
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
                      void meQuery.refetch();
                    }}
                  >
                    Retry
                  </Button>
                }
              />
            );
          })()
        ) : myInvitesQuery.isPending ? (
          <div className="flex flex-col gap-12" aria-label="Loading invites">
            {[0, 1].map((row) => (
              <div
                key={row}
                className="flex min-h-[72px] flex-col justify-center gap-8 rounded-lg border border-border-default bg-bg-page px-16 py-16"
              >
                <div className="h-[16px] w-[180px] animate-pulse rounded-sm bg-bg-muted" />
                <div className="h-[14px] w-[300px] animate-pulse rounded-sm bg-bg-muted" />
              </div>
            ))}
          </div>
        ) : myInvitesQuery.isError ? (
          (() => {
            const loadError = mapMyInvitesLoadError(myInvitesQuery.error);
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
                      void myInvitesQuery.refetch();
                    }}
                  >
                    Retry
                  </Button>
                }
              />
            );
          })()
        ) : (
          <div className="flex flex-col gap-12">
            {myInvitesQuery.data.items.map((invite) => (
              <PendingInviteRow
                key={invite.id}
                invite={invite}
                isPending={acceptingId === invite.id}
                disabled={acceptMutation.isPending}
                onAccept={(target) => {
                  void handleAccept(target);
                }}
              />
            ))}
            {myInvitesQuery.data.meta.totalPages > 1 ? (
              <Pagination
                summary={`Showing ${String(
                  (myInvitesQuery.data.meta.page - 1) * myInvitesQuery.data.meta.limit + 1,
                )}–${String(
                  Math.min(
                    myInvitesQuery.data.meta.page * myInvitesQuery.data.meta.limit,
                    myInvitesQuery.data.meta.totalItems,
                  ),
                )} of ${String(myInvitesQuery.data.meta.totalItems)}`}
                hasPrevious={myInvitesQuery.data.meta.page > 1}
                hasNext={myInvitesQuery.data.meta.page < myInvitesQuery.data.meta.totalPages}
                onPrevious={() => {
                  handlePageChange(myInvitesQuery.data.meta.page - 1);
                }}
                onNext={() => {
                  handlePageChange(myInvitesQuery.data.meta.page + 1);
                }}
              />
            ) : null}
          </div>
        )}

        <div className="flex items-center justify-between gap-16 pt-8">
          <span className="text-body text-text-secondary">Starting something new?</span>
          <Button
            variant="secondary"
            disabled={acceptMutation.isPending}
            onClick={() => {
              void navigate(newWorkspacePath);
            }}
          >
            Create my own workspace
          </Button>
        </div>
      </div>
    </OnboardingLayout>
  );
}
