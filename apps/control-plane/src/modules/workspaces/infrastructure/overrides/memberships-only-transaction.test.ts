import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryMembershipRepository } from "../../../../../test/fakes/workspaces/repositories/in-memory-membership.repository.ts";
import { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../domain/value-objects/workspace-id.value-object.ts";
import { MembershipsOnlyTransaction } from "./memberships-only-transaction.ts";

const USER = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const WORKSPACE = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a01");

describe("MembershipsOnlyTransaction", () => {
  it("asUser passes the given repository to work and returns its result", async () => {
    const memberships = new InMemoryMembershipRepository();
    const transaction = new MembershipsOnlyTransaction(memberships);
    const result = await transaction.asUser(USER, (repositories) => {
      expect(repositories.memberships).toBe(memberships);
      return Promise.resolve("done");
    });
    expect(result).toBe("done");
  });

  // Security: a test override must not hand out repositories it does not have.
  it.each([
    [
      "asWorkspace",
      (t: MembershipsOnlyTransaction, work: () => Promise<string>) =>
        t.asWorkspace({ workspaceId: WORKSPACE, userId: USER }, work),
    ],
    [
      "asNewWorkspace",
      (t: MembershipsOnlyTransaction, work: () => Promise<string>) =>
        t.asNewWorkspace(WORKSPACE, USER, work),
    ],
    [
      "asInviteToken",
      (t: MembershipsOnlyTransaction, work: () => Promise<string>) =>
        t.asInviteToken(USER, TokenHash.create(new Uint8Array(32)), work),
    ],
  ])("%s rejects with VF_INTERNAL and never calls work", async (_name, run) => {
    const transaction = new MembershipsOnlyTransaction(new InMemoryMembershipRepository());
    let called = false;
    const error: unknown = await run(transaction, () => {
      called = true;
      return Promise.resolve("done");
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe("VF_INTERNAL");
    expect(called).toBe(false);
  });
});
