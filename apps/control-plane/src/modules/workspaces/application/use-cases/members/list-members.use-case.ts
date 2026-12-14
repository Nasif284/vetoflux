import { DomainError } from "@vetoflux/errors";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  ListMembers,
  ListMembersInput,
  ListMembersResult,
} from "../../ports/use-cases/members/list-members.use-case.port.ts";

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

export class ListMembersUseCase implements ListMembers {
  readonly #transaction: WorkspacesTransaction;

  constructor(deps: { transaction: WorkspacesTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: ListMembersInput): Promise<ListMembersResult> {
    // Checked before any I/O.
    const limit = checkedLimit(input.limit);
    const after = checkedCursor(input.after);

    // Security: scoped by workspace and caller (Q12); one extra row tells if this is the last page.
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
