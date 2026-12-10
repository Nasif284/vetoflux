import { Navigate, Outlet } from "react-router";
import { useSession } from "../features/auth/index.ts";
import { ROUTES } from "./routes.ts";

export function RequireGuest() {
  const { state } = useSession();

  if (state.status === "authenticated") {
    return <Navigate to={ROUTES.home} replace />;
  }

  return <Outlet />;
}
