import { DomainError } from "@vetoflux/errors";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  ListMyWorkspaces,
  ListMyWorkspacesInput,
  ListMyWorkspacesResult,
} from "../../ports/use-cases/workspaces/list-my-workspaces.use-case.port.ts";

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

function checkedCursor(raw: string | undefined): WorkspaceId | null {
  if (raw === undefined) {
    return null;
  }
  try {
    return WorkspaceId.create(raw);
  } catch {
    // Reported against the cursor, not a workspace id, because that is what the caller sent.
    throw new DomainError("VF_VALIDATION_FAILED", "Cursor is not valid.", {
      details: [{ field: "cursor", rule: "cursor" }],
    });
  }
}

export class ListMyWorkspacesUseCase implements ListMyWorkspaces {
  readonly #transaction: WorkspacesTransaction;

  constructor(deps: { transaction: WorkspacesTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: ListMyWorkspacesInput): Promise<ListMyWorkspacesResult> {
    // Checked before any I/O.
    const limit = checkedLimit(input.limit);
    const after = checkedCursor(input.after);

    // RLS already limits rows to this user; one extra row tells if this is the last page.
    const rows = await this.#transaction.asUser(input.userId, (repositories) =>
      repositories.memberships.listForUser(input.userId, { after, limit: limit + 1 }),
    );

    const items = rows.slice(0, limit);
    const hasMore = rows.length > limit;
    const last = items.at(-1);
    return {
      items,
      nextCursor: hasMore && last !== undefined ? last.workspace.id.value : null,
    };
  }
}
