import type { MembershipReader } from "../../application/ports/membership-reader.ts";

/** Roles set by the test. Roles are stored as any string, so tests can store an unknown one. */
export class FakeMembershipReader implements MembershipReader {
  // Keyed by user, then workspace: joining the two IDs into one string could mix them up.
  readonly #roles = new Map<string, Map<string, string>>();

  setRole(userId: string, workspaceId: string, role: string): void {
    const byWorkspace = this.#roles.get(userId) ?? new Map<string, string>();
    byWorkspace.set(workspaceId, role);
    this.#roles.set(userId, byWorkspace);
  }

  findRole(userId: string, workspaceId: string): Promise<string | null> {
    return Promise.resolve(this.#roles.get(userId)?.get(workspaceId) ?? null);
  }
}
