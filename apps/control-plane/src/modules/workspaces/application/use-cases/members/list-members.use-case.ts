import { DomainError } from "@vetoflux/errors";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import type { MemberProfile } from "../../ports/repositories/member-profile.repository.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";

export interface ListMembersInput {
  workspaceId: WorkspaceId;
  /** The caller, already checked by the guard for the `read` action. */
  userId: UserId;
  /** 1–100; 50 when not given (spec Q24). */
  limit?: number;
  /** The decoded cursor: the last membership id of the previous page (a UUID, without `mem_`). */
  after?: string;
}

export interface ListMembersResult {
  items: MemberProfile[];
  /** The last listed membership id when more may follow; null on the last page. */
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

function checkedCursor(raw: string | undefined): MembershipId | null {
  if (raw === undefined) {
    return null;
  }
  try {
    return MembershipId.create(raw);
  } catch {
    // Reported against the cursor, not a membership id, because that is what the caller sent.
    throw new DomainError("VF_VALIDATION_FAILED", "Cursor is not valid.", {
      details: [{ field: "cursor", rule: "cursor" }],
    });
  }
}

export class ListMembers {
  readonly #transaction: WorkspacesTransaction;

  constructor(deps: { transaction: WorkspacesTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: ListMembersInput): Promise<ListMembersResult> {
    // Checked before any I/O.
    const limit = checkedLimit(input.limit);
    const after = checkedCursor(input.after);

    // Security: the read runs with this workspace and caller set, so the definer function
    // returns rows only for a workspace the caller belongs to (spec Q12).
    // One row more than the page is read, so the last page is known without an empty extra page.
    const { workspaceId, userId } = input;
    const rows = await this.#transaction.asWorkspace({ workspaceId, userId }, (repositories) =>
      repositories.memberProfiles.list(workspaceId, { after, limit: limit + 1 }),
    );

    const items = rows.slice(0, limit);
    const hasMore = rows.length > limit;
    const last = items.at(-1);
    return {
      items,
      nextCursor: hasMore && last !== undefined ? last.membershipId.value : null,
    };
  }
}
