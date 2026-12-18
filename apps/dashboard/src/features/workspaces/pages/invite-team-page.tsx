import { useNavigate, useParams } from "react-router";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Logo } from "../../../shared/ui/logo.tsx";
import { Spinner } from "../../../shared/ui/spinner.tsx";
import { InviteTeamForm } from "../components/invite-team-form.tsx";
import { OnboardingLayout } from "../components/onboarding-layout.tsx";
import { canManageMembers } from "../constants/role-permissions.ts";
import { useWorkspaceBySlug } from "../hooks/use-workspace-by-slug.ts";
import { mapWorkspacesLoadError } from "../messages/workspaces.messages.ts";

export interface InviteTeamPageProps {
  readonly buildMembersPath: (slug: string) => string;
  readonly appPath: string;
}

export function InviteTeamPage({ buildMembersPath, appPath }: InviteTeamPageProps) {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const resolution = useWorkspaceBySlug(slug);

  if (resolution.status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-page">
        <Spinner size="md" />
      </div>
    );
  }

  if (resolution.status === "error") {
    const loadError = mapWorkspacesLoadError(resolution.error);
    return (
      <div className="flex min-h-screen flex-col justify-between bg-bg-page px-48 py-40">
        <header className="flex w-full items-center">
          <Logo variant="horizontal" size="md" />
        </header>
        <main className="flex flex-1 items-center justify-center py-32">
          <div className="w-full max-w-[380px]">
            <Banner
              tone={loadError.tone}
              title={loadError.title}
              message={loadError.message}
              action={
                <Button variant="ghost" size="sm" onClick={resolution.retry}>
                  Retry
                </Button>
              }
            />
          </div>
        </main>
        <footer className="flex w-full items-center">
          <p className="text-small text-text-tertiary">© 2026 Vetoflux</p>
        </footer>
      </div>
    );
  }

  if (resolution.status === "unavailable" || !canManageMembers(resolution.workspace.myRole)) {
    return (
      <div className="flex min-h-screen flex-col justify-between bg-bg-page px-48 py-40">
        <header className="flex w-full items-center">
          <Logo variant="horizontal" size="md" />
        </header>
        <main className="flex flex-1 items-center justify-center py-32">
          <div className="flex w-full max-w-[380px] flex-col gap-16">
            <h1 className="text-heading-1 text-text-primary">Workspace not available</h1>
            <p className="text-body text-text-secondary">
              It doesn’t exist, or you don’t have access to it.
            </p>
            <Button
              variant="primary"
              onClick={() => {
                void navigate(appPath);
              }}
            >
              Go to Vetoflux
            </Button>
          </div>
        </main>
        <footer className="flex w-full items-center">
          <p className="text-small text-text-tertiary">© 2026 Vetoflux</p>
        </footer>
      </div>
    );
  }

  return (
    <OnboardingLayout step={2}>
      <InviteTeamForm
        workspaceId={resolution.workspace.workspaceId}
        onDone={() => {
          void navigate(buildMembersPath(resolution.workspace.slug));
        }}
      />
    </OnboardingLayout>
  );
}
