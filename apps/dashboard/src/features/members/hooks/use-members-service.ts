import { useMemo } from "react";
import { useHttpClient } from "../../auth/index.ts";
import { createMembersService, type MembersService } from "../services/members.service.ts";

export function useMembersService(): MembersService {
  const http = useHttpClient();
  return useMemo(() => createMembersService(http), [http]);
}
