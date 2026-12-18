import { Navigate } from "react-router";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Logo } from "../../../shared/ui/logo.tsx";
import { useMe } from "../hooks/use-me.ts";
import { mapWorkspacesLoadError } from "../messages/workspaces.messages.ts";

export interface AppRedirectPageProps {
  readonly buildMembersPath: (slug: string) => string;
  readonly newWorkspacePath: string;
}

export function AppRedirectPage({ buildMembersPath, newWorkspacePath }: AppRedirectPageProps) {
  const meQuery = useMe();

  if (meQuery.isPending) {
    return (
      <div
        aria-label="Loading workspaces"
        className="flex min-h-screen flex-col justify-between bg-bg-page px-48 py-40"
      >
        <header className="flex w-full items-center">
          <Logo variant="horizontal" size="md" />
        </header>
        <main className="flex flex-1 items-center justify-center py-32">
          <div className="flex flex-col gap-10">
            <div className="h-[12px] w-[180px] animate-pulse rounded-sm bg-bg-subtle" />
            <div className="h-[12px] w-[130px] animate-pulse rounded-sm bg-bg-subtle" />
          </div>
        </main>
        <footer className="flex w-full items-center">
          <p className="text-small text-text-tertiary">© 2026 Vetoflux</p>
        </footer>
      </div>
    );
  }

  if (meQuery.isError) {
    const loadError = mapWorkspacesLoadError(meQuery.error);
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
          </div>
        </main>
        <footer className="flex w-full items-center">
          <p className="text-small text-text-tertiary">© 2026 Vetoflux</p>
        </footer>
      </div>
    );
  }

  const firstWorkspace = meQuery.data.workspaces[0];
  if (firstWorkspace !== undefined) {
    return <Navigate to={buildMembersPath(firstWorkspace.slug)} replace />;
  }

  return <Navigate to={newWorkspacePath} replace />;
}
