import { useState } from "react";
import { Navigate, useNavigate } from "react-router";
import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { OnboardingLayout } from "../components/onboarding-layout.tsx";
import { PendingInviteRow } from "../components/pending-invite-row.tsx";
import { useAcceptMyInvite } from "../hooks/use-accept-my-invite.ts";
import { useMe } from "../hooks/use-me.ts";
import { useMyInvites } from "../hooks/use-my-invites.ts";
import { useWorkspacesService } from "../hooks/use-workspaces-service.ts";
import type { MyInviteSummary } from "../interfaces/workspaces.interfaces.ts";
import { mapAcceptMyInviteError, mapMyInvitesLoadError } from "../messages/workspaces.messages.ts";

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
  const workspacesService = useWorkspacesService();
  const meQuery = useMe();
  const hasWorkspaces = meQuery.data !== undefined && meQuery.data.workspaces.length > 0;
  const myInvitesQuery = useMyInvites(1, meQuery.data !== undefined && !hasWorkspaces);
  const acceptMutation = useAcceptMyInvite();
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [acceptBanner, setAcceptBanner] = useState<DisplayError | null>(null);

  if (hasWorkspaces) {
    return <Navigate to={appPath} replace />;
  }

  if (!myInvitesQuery.isPending && !myInvitesQuery.isError && myInvitesQuery.data.items.length === 0) {
    return <Navigate to={newWorkspacePath} replace />;
  }

  async function handleAccept(invite: MyInviteSummary): Promise<void> {
    setAcceptBanner(null);
    setAcceptingId(invite.id);
    try {
      const accepted = await acceptMutation.mutateAsync(invite.id);
      const freshMe = await workspacesService.fetchMe();
      const matched = freshMe.workspaces.find((ws) => ws.id === accepted.workspaceId);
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

        {meQuery.isPending || myInvitesQuery.isPending ? (
          <div className="flex flex-col gap-12" aria-label="Loading invites">
            {[0, 1].map((row) => (
              <div
                key={row}
                className="flex flex-col gap-8 rounded-lg border border-border-default bg-bg-page px-16 py-14"
              >
                <div className="h-[12px] w-[120px] animate-pulse rounded-sm bg-bg-subtle" />
                <div className="h-[12px] w-[240px] animate-pulse rounded-sm bg-bg-subtle" />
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
