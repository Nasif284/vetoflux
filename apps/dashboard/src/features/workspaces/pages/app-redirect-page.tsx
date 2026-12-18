import { Navigate } from "react-router";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Logo } from "../../../shared/ui/logo.tsx";
import { Spinner } from "../../../shared/ui/spinner.tsx";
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
      <div className="flex min-h-screen items-center justify-center bg-bg-page">
        <Spinner size="md" />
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
