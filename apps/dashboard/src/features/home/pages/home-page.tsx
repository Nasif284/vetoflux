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
    <div className="flex min-h-screen flex-col justify-between bg-bg-page px-48 py-40">
      <header className="flex w-full items-center">
        <Logo variant="horizontal" size="md" />
      </header>
      <main className="flex flex-1 items-center justify-center py-32">
        <div className="flex w-full max-w-[380px] flex-col gap-20">
          <div className="flex flex-col gap-8">
            <h1 className="text-heading-1 text-text-primary">Hi, {displayName}</h1>
            <p className="text-body text-text-secondary">{email}</p>
          </div>

          <p className="text-small-medium text-text-secondary">Your workspaces</p>

          {meQuery.isPending ? (
            <div className="flex items-center gap-8 py-8 text-body text-text-secondary">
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
            <p className="text-body text-text-secondary">You have no workspaces yet.</p>
          ) : (
            <ul className="divide-y divide-border-default overflow-hidden rounded-md border border-border-strong bg-bg-raised">
              {meQuery.data.workspaces.map((workspace) => (
                <li
                  key={workspace.id}
                  className="flex items-center justify-between px-12 py-8"
                >
                  <span className="text-body text-text-primary">{workspace.name}</span>
                  <span className="font-mono text-mono-small text-text-secondary">
                    {workspace.role}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {signOutMutation.isError ? (
            <Banner
              tone="blocked"
              title="Sign-out didn't finish"
              message="Check your connection and try again."
              role="alert"
              action={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    signOutMutation.mutate();
                  }}
                >
                  Retry
                </Button>
              }
            />
          ) : null}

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
        <p className="text-small text-text-tertiary">© 2026 Vetoflux</p>
      </footer>
    </div>
  );
}
