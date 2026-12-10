import { DomainError } from "@vetoflux/errors";
import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { Invite } from "../../../domain/entities/invite.entity.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import type { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";

export interface ListInvitesInput {
  workspaceId: WorkspaceId;
  /** The caller, already checked by the guard for the `manage_members` action. */
  userId: UserId;
  /** 1–100; 50 when not given (spec Q24). */
  limit?: number;
  /** The decoded cursor: the last invite id of the previous page (a UUID, without `inv_`). */
  after?: string;
}

/** One open invite as listed. Never the token hash. */
export interface ListedInvite {
  id: InviteId;
  email: EmailAddress;
  role: InviteRole;
  expiresAt: Date;
  /** True at or after `expiresAt`, so an admin can see which invites to send again. */
  expired: boolean;
  createdAt: Date;
  createdBy: UserId;
}

export interface ListInvitesResult {
  items: ListedInvite[];
  /** The last listed invite id when more may follow; null on the last page. */
  nextCursor: string | null;
}

// Spec Q24.
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

function checkedLimit(raw: number | undefined): number {
  const limit = raw ?? DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new DomainError("VF_VALIDATION_FAILED", "Limit must be a whole number from 1 to 100.", {
      details: [{ field: "limit", rule: "range" }],
    });
  }
  return limit;
}

function checkedCursor(raw: string | undefined): InviteId | null {
  if (raw === undefined) {
    return null;
  }
  try {
    return InviteId.create(raw);
  } catch {
    // Reported against the cursor, not an invite id, because that is what the caller sent.
    throw new DomainError("VF_VALIDATION_FAILED", "Cursor is not valid.", {
      details: [{ field: "cursor", rule: "cursor" }],
    });
  }
}

// Security: fields are copied one by one, so the token hash never leaves the use case.
function toListedInvite(invite: Invite, now: Date): ListedInvite {
  return {
    id: invite.id,
    email: invite.email,
    role: invite.role,
    expiresAt: invite.expiresAt,
    expired: invite.isExpiredAt(now),
    createdAt: invite.createdAt,
    createdBy: invite.createdBy,
  };
}

export class ListInvites {
  readonly #transaction: WorkspacesTransaction;
  readonly #clock: Clock;

  constructor(deps: { transaction: WorkspacesTransaction; clock: Clock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(input: ListInvitesInput): Promise<ListInvitesResult> {
    // Checked before any I/O.
    const limit = checkedLimit(input.limit);
    const after = checkedCursor(input.after);

    // One row more than the page is read, so the last page is known without an empty extra page.
    const { workspaceId, userId } = input;
    const rows = await this.#transaction.asWorkspace({ workspaceId, userId }, (repositories) =>
      repositories.invites.listOpen(workspaceId, { after, limit: limit + 1 }),
    );

    const now = this.#clock.now();
    const items = rows.slice(0, limit).map((invite) => toListedInvite(invite, now));
    const hasMore = rows.length > limit;
    const last = items.at(-1);
    return {
      items,
      nextCursor: hasMore && last !== undefined ? last.id.value : null,
    };
  }
}
