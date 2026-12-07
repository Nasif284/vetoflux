import { createLogger } from "@vetoflux/logger";
import { describe, expect, it } from "vitest";
import { PinoSecurityEventLog } from "./pino-security-event-log.ts";

const USER_ID = "0190a000-0000-7000-8000-000000000001";
const FAMILY_ID = "0190a000-0000-7000-8000-0000000000f1";
const WORKSPACE_ID = "0190a000-0000-7000-8000-0000000000a1";
const FORBIDDEN_KEYS = ["email", "password", "token"];
const PINO_KEYS = ["level", "time", "service", "msg"];

type Entry = Record<string, unknown>;

function setup(): { log: PinoSecurityEventLog; lines: () => Entry[] } {
  const raw: string[] = [];
  const logger = createLogger({
    service: "test",
    level: "info",
    destination: { write: (line) => raw.push(line) },
  });
  return {
    log: new PinoSecurityEventLog(logger),
    lines: () => raw.map((line) => JSON.parse(line) as Entry),
  };
}

/** The one line a call must write; fails the test if there are none or several. */
function onlyLine(entries: Entry[]): Entry {
  expect(entries).toHaveLength(1);
  return entries[0] ?? {};
}

/** Event fields only: pino's own keys removed. */
function eventFields(entry: Entry): Entry {
  return Object.fromEntries(Object.entries(entry).filter(([key]) => !PINO_KEYS.includes(key)));
}

function expectNoSecretKeys(entry: Entry): void {
  for (const key of Object.keys(entry)) {
    expect(FORBIDDEN_KEYS).not.toContain(key.toLowerCase());
  }
}

describe("PinoSecurityEventLog", () => {
  it("logs a failed sign-in as one warn line with the user id and reason", () => {
    const { log, lines } = setup();
    log.signInFailed({ userId: USER_ID, reason: "wrong_password" });
    const entry = onlyLine(lines());
    expect(entry.level).toBe(40);
    expect(eventFields(entry)).toEqual({
      event: "sign_in_failed",
      user_id: USER_ID,
      reason: "wrong_password",
    });
    expectNoSecretKeys(entry);
  });

  it("logs a failed sign-in for an unknown email with a null user id", () => {
    const { log, lines } = setup();
    log.signInFailed({ userId: null, reason: "unknown_email" });
    expect(eventFields(onlyLine(lines()))).toEqual({
      event: "sign_in_failed",
      user_id: null,
      reason: "unknown_email",
    });
  });

  it("logs a locked account with the lock end as an ISO string", () => {
    const { log, lines } = setup();
    log.accountLocked({ userId: USER_ID, lockedUntil: new Date("2026-01-01T12:15:00.000Z") });
    const entry = onlyLine(lines());
    expect(entry.level).toBe(40);
    expect(eventFields(entry)).toEqual({
      event: "account_locked",
      user_id: USER_ID,
      locked_until: "2026-01-01T12:15:00.000Z",
    });
    expectNoSecretKeys(entry);
  });

  it("logs refresh token reuse with the user and family ids", () => {
    const { log, lines } = setup();
    log.refreshReuseDetected({ userId: USER_ID, familyId: FAMILY_ID });
    const entry = onlyLine(lines());
    expect(entry.level).toBe(40);
    expect(eventFields(entry)).toEqual({
      event: "refresh_reuse_detected",
      user_id: USER_ID,
      family_id: FAMILY_ID,
    });
    expectNoSecretKeys(entry);
  });

  it("logs an unknown role denial with the user and workspace ids", () => {
    const { log, lines } = setup();
    log.unknownRoleDenied({ userId: USER_ID, workspaceId: WORKSPACE_ID });
    const entry = onlyLine(lines());
    expect(entry.level).toBe(40);
    expect(eventFields(entry)).toEqual({
      event: "unknown_role_denied",
      user_id: USER_ID,
      workspace_id: WORKSPACE_ID,
    });
    expectNoSecretKeys(entry);
  });
});
