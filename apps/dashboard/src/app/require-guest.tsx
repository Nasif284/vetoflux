import { useEffect } from "react";
import { Navigate, Outlet, useSearchParams } from "react-router";
import { useSession } from "../features/auth/index.ts";
import { cleanReturnPath } from "../shared/lib/return-path.ts";

export interface IRequireGuestProps {
  readonly bootOnMount?: boolean;
}

export function RequireGuest({ bootOnMount = true }: IRequireGuestProps) {
  const { state, boot } = useSession();
  const [searchParams] = useSearchParams();

  useEffect(() => {
    if (bootOnMount && state.status === "unknown") {
      void boot();
    }
  }, [bootOnMount, state.status, boot]);

  if (state.status === "authenticated") {
    const returnTo = cleanReturnPath(searchParams.get("return_to"));
    return <Navigate to={returnTo} replace />;
  }

  return <Outlet />;
}
