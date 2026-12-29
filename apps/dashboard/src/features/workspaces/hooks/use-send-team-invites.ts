import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import {
  createIdempotencyKeyTracker,
  type IIdempotencyKeyTracker,
} from "../../../shared/lib/idempotency-key.ts";
import type { InviteRole } from "../interfaces/workspaces.interfaces.ts";
import { mapCreateInviteError } from "../messages/workspaces.messages.ts";
import { workspacesQueryKeys } from "./query-keys.ts";
import { useWorkspacesService } from "./use-workspaces-service.ts";

export interface ITeamInviteDraftRow {
  readonly id: string;
  readonly email: string;
  readonly role: InviteRole;
  readonly emailError?: string;
  readonly roleError?: string;
}

export interface ITeamInviteRowError {
  readonly field: "email" | "role";
  readonly message: string;
}

export interface ISendTeamInvitesResult {
  readonly sentIds: ReadonlySet<string>;
  readonly rowErrors: ReadonlyMap<string, ITeamInviteRowError>;
  readonly bannerError: IDisplayError | null;
  readonly rateLimited: boolean;
}

export function useSendTeamInvites(workspaceId: string) {
  const queryClient = useQueryClient();
  const workspacesService = useWorkspacesService();
  const [isSending, setIsSending] = useState(false);
  const trackersRef = useRef(new Map<string, IIdempotencyKeyTracker>());

  async function sendRows(rows: readonly ITeamInviteDraftRow[]): Promise<ISendTeamInvitesResult> {
    setIsSending(true);
    const sentIds = new Set<string>();
    const rowErrors = new Map<string, ITeamInviteRowError>();
    let bannerError: IDisplayError | null = null;
    let rateLimited = false;
    let forbidden = false;

    try {
      for (const row of rows) {
        const trimmedEmail = row.email.trim();
        if (trimmedEmail.length === 0) {
          continue;
        }
        let tracker = trackersRef.current.get(row.id);
        if (tracker === undefined) {
          tracker = createIdempotencyKeyTracker();
          trackersRef.current.set(row.id, tracker);
        }
        const idempotencyKey = tracker.keyFor({
          email: trimmedEmail.toLowerCase(),
          role: row.role,
        });

        try {
          await workspacesService.createInvite(
            workspaceId,
            { email: trimmedEmail, role: row.role },
            idempotencyKey,
          );
          sentIds.add(row.id);
          trackersRef.current.delete(row.id);
        } catch (error) {
          const mapped = mapCreateInviteError(error);
          if (mapped.kind === "row") {
            rowErrors.set(row.id, { field: mapped.field, message: mapped.message });
          } else if (mapped.kind === "rate-limit") {
            bannerError = mapped.banner;
            rateLimited = true;
            break;
          } else {
            bannerError = mapped.banner;
            forbidden = true;
            break;
          }
        }
      }

      if (sentIds.size > 0 || forbidden) {
        await queryClient.invalidateQueries({
          queryKey: workspacesQueryKeys.scope(workspaceId),
        });
      }
      if (forbidden) {
        await queryClient.invalidateQueries({
          queryKey: workspacesQueryKeys.me,
        });
      }
    } finally {
      setIsSending(false);
    }

    return { sentIds, rowErrors, bannerError, rateLimited };
  }

  return { isSending, sendRows };
}
