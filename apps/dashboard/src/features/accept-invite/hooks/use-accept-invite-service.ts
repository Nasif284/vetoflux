import { useMemo } from "react";
import { useHttpClient } from "../../auth/index.ts";
import { createAcceptInviteService } from "../services/accept-invite.service.ts";

export function useAcceptInviteService() {
  const http = useHttpClient();
  return useMemo(() => createAcceptInviteService(http), [http]);
}
