import { describe, expect, it } from "vitest";
import { RecordingSecurityEventLog } from "./recording-security-event-log.ts";

describe("RecordingSecurityEventLog", () => {
  it("starts empty", () => {
    expect(new RecordingSecurityEventLog().events).toEqual([]);
  });

  it("records signInFailed", () => {
    const log = new RecordingSecurityEventLog();
    log.signInFailed({ userId: null, reason: "unknown_email" });
    expect(log.events).toEqual([{ type: "signInFailed", userId: null, reason: "unknown_email" }]);
  });

  it("records accountLocked", () => {
    const log = new RecordingSecurityEventLog();
    const lockedUntil = new Date("2026-12-03T10:15:00.000Z");
    log.accountLocked({ userId: "user-1", lockedUntil });
    expect(log.events).toEqual([{ type: "accountLocked", userId: "user-1", lockedUntil }]);
  });

  it("records refreshReuseDetected", () => {
    const log = new RecordingSecurityEventLog();
    log.refreshReuseDetected({ userId: "user-1", familyId: "family-1" });
    expect(log.events).toEqual([
      { type: "refreshReuseDetected", userId: "user-1", familyId: "family-1" },
    ]);
  });

  it("records unknownRoleDenied", () => {
    const log = new RecordingSecurityEventLog();
    log.unknownRoleDenied({ userId: "user-1", workspaceId: "ws-1" });
    expect(log.events).toEqual([
      { type: "unknownRoleDenied", userId: "user-1", workspaceId: "ws-1" },
    ]);
  });

  it("keeps events in the order they happened", () => {
    const log = new RecordingSecurityEventLog();
    log.signInFailed({ userId: "user-1", reason: "wrong_password" });
    log.accountLocked({ userId: "user-1", lockedUntil: new Date(0) });
    log.signInFailed({ userId: "user-1", reason: "locked" });
    expect(log.events.map((e) => e.type)).toEqual([
      "signInFailed",
      "accountLocked",
      "signInFailed",
    ]);
  });
});
