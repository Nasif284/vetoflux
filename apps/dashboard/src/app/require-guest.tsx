import { Navigate, Outlet, useSearchParams } from "react-router";
import { useSession } from "../features/auth/index.ts";
import { cleanReturnPath } from "../shared/lib/return-path.ts";

export function RequireGuest() {
  const { state } = useSession();
  const [searchParams] = useSearchParams();

  if (state.status === "authenticated") {
    const returnTo = cleanReturnPath(searchParams.get("return_to"));
    return <Navigate to={returnTo} replace />;
  }

  return <Outlet />;
}
