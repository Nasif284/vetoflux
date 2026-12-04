import type { MembershipReader } from "../application/ports/membership-reader.ts";

/**
 * Stands in until Day 3 adds the `workspaces` and `memberships` tables (spec Q13 option a).
 * Nobody is a member of anything, so every workspace route answers 403: closed, not open.
 */
export class NoMembershipReader implements MembershipReader {
  findRole(): Promise<string | null> {
    return Promise.resolve(null);
  }
}
