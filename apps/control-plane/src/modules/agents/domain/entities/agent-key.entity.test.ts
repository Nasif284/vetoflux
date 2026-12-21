import { ErrorCodes, ErrorRules, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { AgentKeyModes, type AgentKeyMode } from "../enums/agent-key-mode.enum.ts";
import { AgentKeyStates } from "../enums/agent-key-state.enum.ts";
import { KeyRevokeReasons } from "../enums/key-revoke-reason.enum.ts";
import { AgentId } from "../value-objects/agent-id.value-object.ts";
import { AgentKeyId } from "../value-objects/agent-key-id.value-object.ts";
import { AgentKeyPrefix } from "../value-objects/agent-key-prefix.value-object.ts";
import { AgentKey } from "./agent-key.entity.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

const T0 = new Date("2026-12-08T10:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const ADA = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91");
const BOB = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f92");

function issueInput(
  overrides: { expiresAt?: Date | null; mode?: AgentKeyMode; prefix?: string } = {},
) {
  const mode = overrides.mode ?? AgentKeyModes.LIVE;
  return {
    id: AgentKeyId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f96"),
    workspaceId: WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
    agentId: AgentId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f95"),
    mode,
    prefix: AgentKeyPrefix.create(
      overrides.prefix ?? (mode === AgentKeyModes.LIVE ? "vf_live_abcd" : "vf_test_abcd"),
    ),
    expiresAt: overrides.expiresAt === undefined ? null : overrides.expiresAt,
    now: T0,
    createdBy: ADA,
  };
}

function keyExpiringAt(expiresAt: Date | null): AgentKey {
  return AgentKey.issue(issueInput({ expiresAt }));
}

describe("AgentKey.issue", () => {
  it.each([
    ["in the past", new Date(T0.getTime() - 1)],
    ["exactly now", new Date(T0.getTime())],
    ["365 days and 1 millisecond ahead", new Date(T0.getTime() + 365 * DAY_MS + 1)],
    ["400 days ahead", new Date(T0.getTime() + 400 * DAY_MS)],
    ["that is an Invalid Date (a leap second such as 23:59:60)", new Date("2026-12-31T23:59:60Z")],
  ])("refuses an expiry %s", (_label, expiresAt) => {
    const error = thrown(() => AgentKey.issue(issueInput({ expiresAt })));
    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toEqual([{ field: "expiresAt", rule: ErrorRules.RANGE }]);
  });

  it.each([
    ["1 millisecond ahead", new Date(T0.getTime() + 1)],
    ["exactly 365 days ahead", new Date(T0.getTime() + 365 * DAY_MS)],
    ["no expiry", null],
  ])("accepts an expiry of %s", (_label, expiresAt) => {
    const key = AgentKey.issue(issueInput({ expiresAt }));
    expect(key.expiresAt?.getTime() ?? null).toBe(expiresAt?.getTime() ?? null);
  });

  it("refuses a live key with a test prefix as malformed key material", () => {
    const error = thrown(() =>
      AgentKey.issue(issueInput({ mode: AgentKeyModes.LIVE, prefix: "vf_test_abcd" })),
    );
    expect(error.code).toBe(ErrorCodes.INTERNAL);
  });

  it("refuses a test key with a live prefix as malformed key material", () => {
    const error = thrown(() =>
      AgentKey.issue(issueInput({ mode: AgentKeyModes.TEST, prefix: "vf_live_abcd" })),
    );
    expect(error.code).toBe(ErrorCodes.INTERNAL);
  });

  it("issues an active, never used, not revoked key", () => {
    const key = AgentKey.issue(issueInput());
    expect(key.mode).toBe(AgentKeyModes.LIVE);
    expect(key.prefix.value).toBe("vf_live_abcd");
    expect(key.lastUsedAt).toBeNull();
    expect(key.revokedAt).toBeNull();
    expect(key.revokedBy).toBeNull();
    expect(key.revokeReason).toBeNull();
    expect(key.createdBy?.equals(ADA)).toBe(true);
    expect(key.createdAt).toEqual(T0);
    expect(key.stateAt(T0)).toBe(AgentKeyStates.ACTIVE);
  });
});

describe("AgentKey.revoke", () => {
  it("AgentKey.revoke refuses an already revoked key", () => {
    const key = keyExpiringAt(null);
    key.revoke(ADA, KeyRevokeReasons.ROTATED, T0);
    const error = thrown(() => {
      key.revoke(BOB, KeyRevokeReasons.COMPROMISED, new Date(T0.getTime() + 1000));
    });
    expect(error.code).toBe(ErrorCodes.CONFLICT);
    // The first revoke stays on record.
    expect(key.revokedBy?.equals(ADA)).toBe(true);
    expect(key.revokeReason).toBe(KeyRevokeReasons.ROTATED);
    expect(key.revokedAt).toEqual(T0);
  });

  it("records who, why and when", () => {
    const key = keyExpiringAt(null);
    const at = new Date(T0.getTime() + 5000);
    key.revoke(BOB, KeyRevokeReasons.UNUSED, at);
    expect(key.revokedBy?.equals(BOB)).toBe(true);
    expect(key.revokeReason).toBe(KeyRevokeReasons.UNUSED);
    expect(key.revokedAt).toEqual(at);
    expect(key.stateAt(at)).toBe(AgentKeyStates.REVOKED);
  });

  it("can revoke a key that has already expired", () => {
    const key = keyExpiringAt(new Date(T0.getTime() + DAY_MS));
    const later = new Date(T0.getTime() + 2 * DAY_MS);
    expect(key.stateAt(later)).toBe(AgentKeyStates.EXPIRED);
    expect(() => {
      key.revoke(ADA, KeyRevokeReasons.OTHER, later);
    }).not.toThrow();
    expect(key.stateAt(later)).toBe(AgentKeyStates.REVOKED);
  });
});

describe("AgentKey.stateAt", () => {
  it("AgentKey.stateAt is expired exactly at expires_at", () => {
    const expiresAt = new Date(T0.getTime() + DAY_MS);
    const key = keyExpiringAt(expiresAt);
    expect(key.stateAt(new Date(expiresAt.getTime() - 1))).toBe(AgentKeyStates.ACTIVE);
    expect(key.stateAt(new Date(expiresAt.getTime()))).toBe(AgentKeyStates.EXPIRED);
    expect(key.stateAt(new Date(expiresAt.getTime() + 1))).toBe(AgentKeyStates.EXPIRED);
    expect(key.isActiveAt(new Date(expiresAt.getTime() - 1))).toBe(true);
    expect(key.isActiveAt(new Date(expiresAt.getTime()))).toBe(false);
  });

  it("is active for ever when there is no expiry", () => {
    const key = keyExpiringAt(null);
    const farFuture = new Date(T0.getTime() + 50 * 365 * DAY_MS);
    expect(key.stateAt(farFuture)).toBe(AgentKeyStates.ACTIVE);
    expect(key.isActiveAt(farFuture)).toBe(true);
  });

  it("is revoked, not expired, when a key is both", () => {
    const key = keyExpiringAt(new Date(T0.getTime() + DAY_MS));
    key.revoke(ADA, KeyRevokeReasons.ROTATED, T0);
    expect(key.stateAt(new Date(T0.getTime() + 2 * DAY_MS))).toBe(AgentKeyStates.REVOKED);
    expect(key.isActiveAt(T0)).toBe(false);
  });
});

describe("AgentKey.restore", () => {
  it("rebuilds a key from stored state", () => {
    const issued = keyExpiringAt(null);
    const restored = AgentKey.restore({
      id: issued.id,
      workspaceId: issued.workspaceId,
      agentId: issued.agentId,
      mode: issued.mode,
      prefix: issued.prefix,
      expiresAt: null,
      lastUsedAt: new Date("2026-12-09T00:00:00Z"),
      revokedAt: null,
      revokedBy: null,
      revokeReason: null,
      createdBy: issued.createdBy,
      createdAt: issued.createdAt,
    });
    expect(restored.lastUsedAt).toEqual(new Date("2026-12-09T00:00:00Z"));
    expect(restored.stateAt(T0)).toBe(AgentKeyStates.ACTIVE);
  });
});
