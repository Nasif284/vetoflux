import { useEffect } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { BootFailedPage, useSession } from "../features/auth/index.ts";
import { cleanReturnPath } from "../shared/lib/return-path.ts";
import { Spinner } from "../shared/ui/spinner.tsx";
import { ROUTES } from "./routes.ts";

export function RequireAuth() {
  const { state, boot } = useSession();
  const location = useLocation();

  useEffect(() => {
    if (state.status === "unknown") {
      void boot();
    }
  }, [state.status, boot]);

  if (state.status === "unknown" || state.status === "booting") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-bg-page">
        <Spinner size="md" label="Loading session" />
      </main>
    );
  }

  if (state.status === "boot-failed") {
    return (
      <BootFailedPage
        onRetry={() => {
          void boot();
        }}
      />
    );
  }

  if (state.status === "unauthenticated") {
    const returnTo = cleanReturnPath(`${location.pathname}${location.search}`);
    const loginPath =
      returnTo === ROUTES.home
        ? ROUTES.login
        : `${ROUTES.login}?return_to=${encodeURIComponent(returnTo)}`;
    return <Navigate to={loginPath} replace />;
  }

  return <Outlet />;
}
