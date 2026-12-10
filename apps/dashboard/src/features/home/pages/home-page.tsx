import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Logo } from "../../../shared/ui/logo.tsx";
import { Spinner } from "../../../shared/ui/spinner.tsx";
import { useSession, useSignOut } from "../../auth/index.ts";
import { useMe } from "../hooks/use-me.ts";

export function HomePage() {
  const { state } = useSession();
  const meQuery = useMe();
  const signOutMutation = useSignOut();

  const fallbackUser = state.status === "authenticated" ? state.session.user : null;
  const displayName = meQuery.data?.user.displayName ?? fallbackUser?.displayName ?? "";
  const email = meQuery.data?.user.email ?? fallbackUser?.email ?? "";

  return (
    <div className="flex min-h-screen flex-col justify-between bg-bg-page px-12 py-10">
      <header className="flex w-full items-center">
        <Logo variant="horizontal" size="md" />
      </header>
      <main className="flex flex-1 items-center justify-center py-8">
        <div className="flex w-full max-w-[380px] flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h1 className="text-2xl leading-8 font-semibold tracking-tight text-text-primary">
              Hi, {displayName}
            </h1>
            <p className="text-sm leading-5 text-text-secondary">{email}</p>
          </div>

          <p className="text-[13px] leading-4 font-medium text-text-secondary">
            Your workspaces
          </p>

          {meQuery.isPending ? (
            <div className="flex items-center gap-2 py-2 text-sm text-text-secondary">
              <Spinner size="sm" />
              <span>Loading workspaces…</span>
            </div>
          ) : meQuery.isError ? (
            <Banner
              tone="blocked"
              title="Could not load workspaces"
              message="Check your connection, then try again."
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
          ) : meQuery.data.workspaces.length === 0 ? (
            <p className="text-sm leading-5 text-text-secondary">You have no workspaces yet.</p>
          ) : (
            <ul className="divide-y divide-border-default overflow-hidden rounded-md border border-border-strong bg-bg-raised">
              {meQuery.data.workspaces.map((workspace) => (
                <li
                  key={workspace.id}
                  className="flex items-center justify-between px-3 py-2.5"
                >
                  <span className="text-sm leading-5 text-text-primary">{workspace.name}</span>
                  <span className="font-mono text-xs leading-4 text-text-secondary">
                    {workspace.role}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <Button
            variant="secondary"
            className="w-full"
            loading={signOutMutation.isPending}
            onClick={() => {
              signOutMutation.mutate();
            }}
          >
            Sign out
          </Button>
        </div>
      </main>
      <footer className="flex w-full items-center">
        <p className="text-xs leading-4 text-text-tertiary">© 2026 Vetoflux</p>
      </footer>
    </div>
  );
}
