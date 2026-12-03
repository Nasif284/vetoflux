import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import {
  ACTION_TOKEN_TTL_MS,
  ActionToken,
  type ActionTokenPurpose,
  type ActionTokenState,
} from "./action-token.ts";

const NOW = new Date("2026-12-03T10:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

function at(offsetMs: number, base: Date = NOW): Date {
  return new Date(base.getTime() + offsetMs);
}

function hashOf(byte = 7, length = 32): Uint8Array {
  return new Uint8Array(length).fill(byte);
}

type IssueInput = Parameters<typeof ActionToken.issue>[0];

function issueInput(overrides: Partial<IssueInput> = {}): IssueInput {
  return {
    id: "token-1",
    userId: "user-1",
    purpose: "email_verify",
    tokenHash: hashOf(),
    now: new Date(NOW),
    ...overrides,
  };
}

function stateOf(overrides: Partial<ActionTokenState> = {}): ActionTokenState {
  return {
    id: "token-1",
    userId: "user-1",
    purpose: "email_verify",
    tokenHash: hashOf(),
    expiresAt: at(DAY_MS),
    usedAt: null,
    createdAt: new Date(NOW),
    ...overrides,
  };
}

function expectDomainError(action: () => unknown, code: string): void {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe(code);
    return;
  }
  throw new Error(`expected a DomainError with code ${code}`);
}

describe("ACTION_TOKEN_TTL_MS", () => {
  it("gives email verification tokens 24 hours", () => {
    expect(ACTION_TOKEN_TTL_MS.email_verify).toBe(86_400_000);
  });

  it("is frozen so the lifetimes cannot be changed at runtime", () => {
    expect(Object.isFrozen(ACTION_TOKEN_TTL_MS)).toBe(true);
  });
});

describe("ActionToken.issue", () => {
  describe("rejects", () => {
    it("rejects a token hash shorter than 32 bytes", () => {
      expectDomainError(() => ActionToken.issue(issueInput({ tokenHash: hashOf(7, 31) })), "VF_INTERNAL_ERROR");
    });

    it("rejects a token hash longer than 32 bytes", () => {
      expectDomainError(() => ActionToken.issue(issueInput({ tokenHash: hashOf(7, 33) })), "VF_INTERNAL_ERROR");
    });

    it("rejects an empty token hash", () => {
      expectDomainError(() => ActionToken.issue(issueInput({ tokenHash: new Uint8Array(0) })), "VF_INTERNAL_ERROR");
    });

    it("rejects an empty id", () => {
      expectDomainError(() => ActionToken.issue(issueInput({ id: "" })), "VF_INTERNAL_ERROR");
    });

    it("rejects an empty user id", () => {
      expectDomainError(() => ActionToken.issue(issueInput({ userId: "" })), "VF_INTERNAL_ERROR");
    });
  });

  describe("accepts", () => {
    it("expires 24 hours after issue for email verification", () => {
      const token = ActionToken.issue(issueInput());
      expect(token.expiresAt.getTime()).toBe(NOW.getTime() + ACTION_TOKEN_TTL_MS.email_verify);
    });

    it("starts unused with createdAt set to now", () => {
      const token = ActionToken.issue(issueInput());
      expect(token.usedAt).toBeNull();
      expect(token.createdAt.getTime()).toBe(NOW.getTime());
    });

    it("keeps id, user id, purpose and hash", () => {
      const token = ActionToken.issue(issueInput());
      expect(token.id).toBe("token-1");
      expect(token.userId).toBe("user-1");
      expect(token.purpose).toBe("email_verify");
      expect(Array.from(token.tokenHash)).toEqual(Array.from(hashOf()));
    });
  });

  describe("copies its inputs", () => {
    it("is not changed when the input hash is mutated afterwards", () => {
      const input = hashOf();
      const token = ActionToken.issue(issueInput({ tokenHash: input }));
      input.fill(0);
      expect(Array.from(token.tokenHash)).toEqual(Array.from(hashOf()));
    });

    it("is not changed when the returned hash is mutated", () => {
      const token = ActionToken.issue(issueInput());
      token.tokenHash.fill(0);
      expect(Array.from(token.tokenHash)).toEqual(Array.from(hashOf()));
    });

    it("is not changed when the input date is mutated afterwards", () => {
      const now = new Date(NOW);
      const token = ActionToken.issue(issueInput({ now }));
      now.setTime(0);
      expect(token.createdAt.getTime()).toBe(NOW.getTime());
      expect(token.expiresAt.getTime()).toBe(NOW.getTime() + DAY_MS);
    });

    it("is not changed when a returned date is mutated", () => {
      const token = ActionToken.issue(issueInput());
      token.expiresAt.setTime(0);
      token.createdAt.setTime(0);
      expect(token.expiresAt.getTime()).toBe(NOW.getTime() + DAY_MS);
      expect(token.createdAt.getTime()).toBe(NOW.getTime());
    });
  });
});

describe("ActionToken.restore", () => {
  describe("rejects", () => {
    it("rejects a token hash that is not 32 bytes", () => {
      expectDomainError(() => ActionToken.restore(stateOf({ tokenHash: hashOf(7, 16) })), "VF_INTERNAL_ERROR");
    });

    it("rejects an empty id", () => {
      expectDomainError(() => ActionToken.restore(stateOf({ id: "" })), "VF_INTERNAL_ERROR");
    });

    it("rejects an empty user id", () => {
      expectDomainError(() => ActionToken.restore(stateOf({ userId: "" })), "VF_INTERNAL_ERROR");
    });

    it("rejects a purpose it does not know", () => {
      const unknown = "password_reset" as ActionTokenPurpose;
      expectDomainError(() => ActionToken.restore(stateOf({ purpose: unknown })), "VF_INTERNAL_ERROR");
    });
  });

  describe("accepts", () => {
    it("restores every stored field", () => {
      const usedAt = at(1000);
      const token = ActionToken.restore(stateOf({ usedAt }));
      expect(token.id).toBe("token-1");
      expect(token.userId).toBe("user-1");
      expect(token.purpose).toBe("email_verify");
      expect(token.expiresAt.getTime()).toBe(at(DAY_MS).getTime());
      expect(token.usedAt?.getTime()).toBe(usedAt.getTime());
      expect(token.createdAt.getTime()).toBe(NOW.getTime());
    });
  });

  describe("copies its inputs", () => {
    it("is not changed when the input hash is mutated afterwards", () => {
      const input = hashOf();
      const token = ActionToken.restore(stateOf({ tokenHash: input }));
      input.fill(0);
      expect(Array.from(token.tokenHash)).toEqual(Array.from(hashOf()));
    });

    it("is not changed when the returned hash is mutated", () => {
      const token = ActionToken.restore(stateOf());
      token.tokenHash.fill(0);
      expect(Array.from(token.tokenHash)).toEqual(Array.from(hashOf()));
    });

    it("is not changed when input dates are mutated afterwards", () => {
      const expiresAt = at(DAY_MS);
      const usedAt = at(1000);
      const createdAt = new Date(NOW);
      const token = ActionToken.restore(stateOf({ expiresAt, usedAt, createdAt }));
      expiresAt.setTime(0);
      usedAt.setTime(0);
      createdAt.setTime(0);
      expect(token.expiresAt.getTime()).toBe(at(DAY_MS).getTime());
      expect(token.usedAt?.getTime()).toBe(at(1000).getTime());
      expect(token.createdAt.getTime()).toBe(NOW.getTime());
    });

    it("is not changed when returned dates are mutated", () => {
      const token = ActionToken.restore(stateOf({ usedAt: at(1000) }));
      token.expiresAt.setTime(0);
      token.usedAt?.setTime(0);
      token.createdAt.setTime(0);
      expect(token.expiresAt.getTime()).toBe(at(DAY_MS).getTime());
      expect(token.usedAt?.getTime()).toBe(at(1000).getTime());
      expect(token.createdAt.getTime()).toBe(NOW.getTime());
    });
  });
});

describe("ActionToken.checkUsable", () => {
  it("returns used when the token was already used", () => {
    const token = ActionToken.restore(stateOf({ usedAt: at(1000) }));
    expect(token.checkUsable(at(2000))).toBe("used");
  });

  it("returns used, not expired, when the token is used and also expired", () => {
    const token = ActionToken.restore(stateOf({ usedAt: at(1000) }));
    expect(token.checkUsable(at(2 * DAY_MS))).toBe("used");
  });

  it("returns expired exactly at expiresAt", () => {
    const token = ActionToken.restore(stateOf());
    expect(token.checkUsable(at(DAY_MS))).toBe("expired");
  });

  it("returns expired after expiresAt", () => {
    const token = ActionToken.restore(stateOf());
    expect(token.checkUsable(at(DAY_MS + 1))).toBe("expired");
  });

  it("returns ok 1 ms before expiresAt", () => {
    const token = ActionToken.restore(stateOf());
    expect(token.checkUsable(at(DAY_MS - 1))).toBe("ok");
  });

  it("returns ok for a freshly issued token", () => {
    const token = ActionToken.issue(issueInput());
    expect(token.checkUsable(at(1000))).toBe("ok");
  });
});

describe("ActionToken.markUsed", () => {
  describe("rejects", () => {
    it("rejects a second use with VF_TOKEN_INVALID", () => {
      const token = ActionToken.issue(issueInput());
      token.markUsed(at(1000));
      expectDomainError(() => { token.markUsed(at(2000)); }, "VF_TOKEN_INVALID");
    });

    it("keeps the first usedAt when a second use is rejected", () => {
      const token = ActionToken.issue(issueInput());
      token.markUsed(at(1000));
      expect(() => { token.markUsed(at(2000)); }).toThrow(DomainError);
      expect(token.usedAt?.getTime()).toBe(at(1000).getTime());
    });

    it("rejects an expired token with VF_TOKEN_INVALID", () => {
      const token = ActionToken.issue(issueInput());
      expectDomainError(() => { token.markUsed(at(DAY_MS)); }, "VF_TOKEN_INVALID");
    });

    it("leaves usedAt empty when an expired token is rejected", () => {
      const token = ActionToken.issue(issueInput());
      expect(() => { token.markUsed(at(DAY_MS)); }).toThrow(DomainError);
      expect(token.usedAt).toBeNull();
    });

    it("uses the same error code for used and expired tokens", () => {
      const used = ActionToken.restore(stateOf({ usedAt: at(1000) }));
      const expired = ActionToken.restore(stateOf());
      let usedCode = "";
      let expiredCode = "";
      try {
        used.markUsed(at(2000));
      } catch (error) {
        usedCode = (error as DomainError).code;
      }
      try {
        expired.markUsed(at(DAY_MS));
      } catch (error) {
        expiredCode = (error as DomainError).code;
      }
      expect(usedCode).toBe("VF_TOKEN_INVALID");
      expect(expiredCode).toBe(usedCode);
    });
  });

  describe("accepts", () => {
    it("sets usedAt to now when the token is usable", () => {
      const token = ActionToken.issue(issueInput());
      token.markUsed(at(1000));
      expect(token.usedAt?.getTime()).toBe(at(1000).getTime());
      expect(token.checkUsable(at(2000))).toBe("used");
    });

    it("accepts use 1 ms before expiresAt", () => {
      const token = ActionToken.issue(issueInput());
      token.markUsed(at(DAY_MS - 1));
      expect(token.usedAt?.getTime()).toBe(at(DAY_MS - 1).getTime());
    });

    it("copies the date it was given", () => {
      const token = ActionToken.issue(issueInput());
      const now = at(1000);
      token.markUsed(now);
      now.setTime(0);
      expect(token.usedAt?.getTime()).toBe(at(1000).getTime());
    });
  });
});
