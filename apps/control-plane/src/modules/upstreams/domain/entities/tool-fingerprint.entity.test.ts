import { ErrorCodes, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { ToolFingerprintStatuses } from "../enums/tool-fingerprint-status.enum.ts";
import { FingerprintHashes } from "../value-objects/fingerprint-hashes.value-object.ts";
import { ToolDefinition } from "../value-objects/tool-definition.value-object.ts";
import { ToolFingerprintId } from "../value-objects/tool-fingerprint-id.value-object.ts";
import { ToolId } from "../value-objects/tool-id.value-object.ts";
import { ToolFingerprint } from "./tool-fingerprint.entity.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const T1 = new Date("2026-12-09T11:00:00Z");
const T2 = new Date("2026-12-10T12:00:00Z");
const ID = ToolFingerprintId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const TOOL_ID = ToolId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const REVIEWER = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91");
const OTHER = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f92");
const HASHES = FingerprintHashes.create({
  description: new Uint8Array(32).fill(1),
  schema: new Uint8Array(32).fill(2),
});
const DEFINITION = ToolDefinition.create({ name: "read_file", inputSchema: { type: "object" } });

function record(now: Date = T0): ToolFingerprint {
  return ToolFingerprint.record({
    id: ID,
    toolId: TOOL_ID,
    hashes: HASHES,
    definition: DEFINITION,
    now,
  });
}

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectAlreadyReviewed(fn: () => unknown): void {
  const error = thrown(fn);
  expect(isDomainError(error)).toBe(true);
  if (!isDomainError(error)) return;
  expect(error.code).toBe(ErrorCodes.ALREADY_REVIEWED);
}

describe("ToolFingerprint", () => {
  it("ToolFingerprint refuses to be approved or rejected twice", () => {
    for (const first of ["approve", "reject"] as const) {
      const fingerprint = record();
      fingerprint[first](REVIEWER, T1);
      const status = fingerprint.status;
      for (const second of ["approve", "reject"] as const) {
        expectAlreadyReviewed(() => {
          fingerprint[second](OTHER, T2);
        });
        expect(fingerprint.status).toBe(status);
        expect(fingerprint.reviewedBy?.equals(REVIEWER)).toBe(true);
        expect(fingerprint.reviewedAt?.toISOString()).toBe(T1.toISOString());
      }
    }
  });

  it("record starts pending review with no reviewer", () => {
    const fingerprint = record();
    expect(fingerprint.id.equals(ID)).toBe(true);
    expect(fingerprint.toolId.equals(TOOL_ID)).toBe(true);
    expect(fingerprint.hashes.equals(HASHES)).toBe(true);
    expect(fingerprint.definition.name.value).toBe("read_file");
    expect(fingerprint.status).toBe(ToolFingerprintStatuses.PENDING_REVIEW);
    expect(fingerprint.reviewedBy).toBeNull();
    expect(fingerprint.reviewedAt).toBeNull();
    expect(fingerprint.createdAt.toISOString()).toBe(T0.toISOString());
  });

  it("approve records the reviewer and the time", () => {
    const fingerprint = record();
    fingerprint.approve(REVIEWER, T1);
    expect(fingerprint.status).toBe(ToolFingerprintStatuses.APPROVED);
    expect(fingerprint.reviewedBy?.equals(REVIEWER)).toBe(true);
    expect(fingerprint.reviewedAt?.toISOString()).toBe(T1.toISOString());
  });

  it("reject records the reviewer and the time", () => {
    const fingerprint = record();
    fingerprint.reject(REVIEWER, T1);
    expect(fingerprint.status).toBe(ToolFingerprintStatuses.REJECTED);
    expect(fingerprint.reviewedBy?.equals(REVIEWER)).toBe(true);
    expect(fingerprint.reviewedAt?.toISOString()).toBe(T1.toISOString());
  });

  it("copies dates in and out", () => {
    const createdAt = new Date(T0);
    const reviewedAt = new Date(T1);
    const fingerprint = record(createdAt);
    fingerprint.approve(REVIEWER, reviewedAt);
    createdAt.setFullYear(1999);
    reviewedAt.setFullYear(1999);
    fingerprint.createdAt.setFullYear(1999);
    fingerprint.reviewedAt?.setFullYear(1999);
    expect(fingerprint.createdAt.toISOString()).toBe(T0.toISOString());
    expect(fingerprint.reviewedAt?.toISOString()).toBe(T1.toISOString());
  });

  it("restore loads a stored review, which cannot be reviewed again", () => {
    const createdAt = new Date(T0);
    const reviewedAt = new Date(T1);
    const restored = ToolFingerprint.restore({
      id: ID,
      toolId: TOOL_ID,
      hashes: HASHES,
      definition: DEFINITION,
      status: ToolFingerprintStatuses.REJECTED,
      reviewedBy: REVIEWER,
      reviewedAt,
      createdAt,
    });
    createdAt.setFullYear(1999);
    reviewedAt.setFullYear(1999);
    expect(restored.status).toBe(ToolFingerprintStatuses.REJECTED);
    expect(restored.reviewedBy?.equals(REVIEWER)).toBe(true);
    expect(restored.reviewedAt?.toISOString()).toBe(T1.toISOString());
    expect(restored.createdAt.toISOString()).toBe(T0.toISOString());
    expectAlreadyReviewed(() => {
      restored.approve(OTHER, T2);
    });
  });
});
