import { Route, Routes, useSearchParams } from "react-router";
import { SessionEndedBanner, useSession } from "../features/auth/index.ts";
import { HomePage } from "../features/home/index.ts";
import { NotFoundPage } from "../features/system/index.ts";
import { cleanReturnPath } from "../shared/lib/return-path.ts";
import { AuthLayout } from "../shared/ui/auth-layout.tsx";
import { RequireAuth } from "./require-auth.tsx";
import { RequireGuest } from "./require-guest.tsx";
import { ROUTES } from "./routes.ts";

function LoginPlaceholderPage() {
  const { state } = useSession();
  const [searchParams] = useSearchParams();
  const returnTo = cleanReturnPath(searchParams.get("return_to"));
  const sessionEnded =
    state.status === "unauthenticated" && state.reason === "session-ended";

  return (
    <AuthLayout title="Sign in" subtitle="Sign in to your Vetoflux workspace.">
      <div className="flex flex-col gap-4">
        <SessionEndedBanner visible={sessionEnded} />
        <p className="text-xs leading-4 text-text-secondary">{returnTo}</p>
      </div>
    </AuthLayout>
  );
}

export function AppRouter() {
  return (
    <Routes>
      <Route element={<RequireAuth />}>
        <Route path={ROUTES.home} element={<HomePage />} />
      </Route>
      <Route element={<RequireGuest />}>
        <Route path={ROUTES.login} element={<LoginPlaceholderPage />} />
      </Route>
      <Route path="*" element={<NotFoundPage homePath={ROUTES.home} />} />
    </Routes>
  );
}
