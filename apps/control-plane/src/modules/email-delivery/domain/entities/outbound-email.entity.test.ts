import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { EmailTemplate } from "../value-objects/email-template.value-object.ts";
import { RetryPolicy } from "../services/retry-policy.ts";
import type {
  EmailFailureCategory,
  PermanentFailureCategory,
  TransientFailureCategory,
} from "../enums/email-failure-category.enum.ts";
import { OutboundEmail } from "./outbound-email.entity.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectDomainError(fn: () => unknown, code: string): DomainError {
  const error = thrown(fn);
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe(code);
  return error as DomainError;
}

const T0 = new Date("2026-12-08T10:00:00Z");
const MINUTE_MS = 60 * 1000;
const NEXT_AT = new Date("2026-12-08T09:59:00Z");
const SENT_AT = new Date("2026-12-08T09:00:00Z");

interface RestoreOverrides {
  status?: "queued" | "sent" | "failed";
  attempts?: number;
  lastError?: EmailFailureCategory | null;
  providerMessageId?: string | null;
  sentAt?: Date | null;
}

function restore(overrides: RestoreOverrides = {}): OutboundEmail {
  return OutboundEmail.restore({
    id: "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fa1",
    template: EmailTemplate.create("invite"),
    toEmail: EmailAddress.create("ada@example.com"),
    status: "queued",
    attempts: 0,
    nextAttemptAt: new Date(NEXT_AT.getTime()),
    lastError: null,
    providerMessageId: null,
    sentAt: null,
    ...overrides,
  });
}

function sentRow(): OutboundEmail {
  return restore({ status: "sent", attempts: 1, providerMessageId: "msg-1", sentAt: SENT_AT });
}

function failedRow(): OutboundEmail {
  return restore({ status: "failed", attempts: 8, lastError: "timeout" });
}

const TRANSIENT: TransientFailureCategory[] = ["provider_unavailable", "timeout", "link_off_origin"];
const PERMANENT: PermanentFailureCategory[] = [
  "provider_rejected",
  "payload_unreadable",
  "link_expired",
];

describe("OutboundEmail closed rows", () => {
  it.each(["sent", "failed"] as const)("refuses markSent on a %s row", (status) => {
    const email = status === "sent" ? sentRow() : failedRow();
    const before = { attempts: email.attempts, status: email.status, sentAt: email.sentAt };
    expectDomainError(() => {
      email.markSent("msg-2", T0);
    }, "VF_CONFLICT");
    expect({ attempts: email.attempts, status: email.status, sentAt: email.sentAt }).toEqual(before);
  });

  it.each(["sent", "failed"] as const)(
    "refuses recordTransientFailure on a %s row",
    (status) => {
      const email = status === "sent" ? sentRow() : failedRow();
      const before = { attempts: email.attempts, status: email.status, lastError: email.lastError };
      expectDomainError(
        () => {
          email.recordTransientFailure("timeout", T0, new RetryPolicy());
        },
        "VF_CONFLICT",
      );
      expect({
        attempts: email.attempts,
        status: email.status,
        lastError: email.lastError,
      }).toEqual(before);
    },
  );

  it.each(["sent", "failed"] as const)(
    "refuses recordPermanentFailure on a %s row",
    (status) => {
      const email = status === "sent" ? sentRow() : failedRow();
      const before = { attempts: email.attempts, status: email.status, lastError: email.lastError };
      expectDomainError(() => {
        email.recordPermanentFailure("provider_rejected");
      }, "VF_CONFLICT");
      expect({
        attempts: email.attempts,
        status: email.status,
        lastError: email.lastError,
      }).toEqual(before);
    },
  );
});

describe("OutboundEmail.markSent", () => {
  it("marks the row sent with the provider id and time", () => {
    const email = restore({ attempts: 2 });
    email.markSent("msg-9", T0);
    expect(email.status).toBe("sent");
    expect(email.providerMessageId).toBe("msg-9");
    expect(email.sentAt?.getTime()).toBe(T0.getTime());
    expect(email.attempts).toBe(3);
  });
});

describe("OutboundEmail.recordTransientFailure", () => {
  it.each(TRANSIENT)("keeps the row queued and retries one minute later on %s", (category) => {
    const email = restore();
    email.recordTransientFailure(category, T0, new RetryPolicy());
    expect(email.status).toBe("queued");
    expect(email.attempts).toBe(1);
    expect(email.lastError).toBe(category);
    expect(email.nextAttemptAt.getTime()).toBe(T0.getTime() + MINUTE_MS);
  });

  it("backs off to 64 minutes after the seventh attempt", () => {
    const email = restore({ attempts: 6 });
    email.recordTransientFailure("timeout", T0, new RetryPolicy());
    expect(email.status).toBe("queued");
    expect(email.attempts).toBe(7);
    expect(email.nextAttemptAt.getTime()).toBe(T0.getTime() + 64 * MINUTE_MS);
  });

  it("fails the row on the eighth attempt and leaves the next attempt time alone", () => {
    const email = restore({ attempts: 7 });
    email.recordTransientFailure("provider_unavailable", T0, new RetryPolicy());
    expect(email.status).toBe("failed");
    expect(email.attempts).toBe(8);
    expect(email.lastError).toBe("provider_unavailable");
    expect(email.nextAttemptAt.getTime()).toBe(NEXT_AT.getTime());
  });
});

describe("OutboundEmail.recordPermanentFailure", () => {
  it.each(PERMANENT)("fails the row on %s", (category) => {
    const email = restore({ attempts: 2 });
    email.recordPermanentFailure(category);
    expect(email.status).toBe("failed");
    expect(email.lastError).toBe(category);
  });

  it("counts an attempt when the provider rejected the email", () => {
    const email = restore({ attempts: 2 });
    email.recordPermanentFailure("provider_rejected");
    expect(email.attempts).toBe(3);
  });

  it.each(["payload_unreadable", "link_expired"] as const)(
    "does not count an attempt on %s because nothing was sent",
    (category) => {
      const email = restore({ attempts: 2 });
      email.recordPermanentFailure(category);
      expect(email.attempts).toBe(2);
    },
  );
});

describe("OutboundEmail getters", () => {
  it("returns every restored field", () => {
    const email = restore({ lastError: "timeout", providerMessageId: "m", sentAt: SENT_AT });
    expect(email.id).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fa1");
    expect(email.template.value).toBe("invite");
    expect(email.toEmail.value).toBe("ada@example.com");
    expect(email.status).toBe("queued");
    expect(email.attempts).toBe(0);
    expect(email.lastError).toBe("timeout");
    expect(email.providerMessageId).toBe("m");
    expect(email.nextAttemptAt.getTime()).toBe(NEXT_AT.getTime());
    expect(email.sentAt?.getTime()).toBe(SENT_AT.getTime());
  });

  it("returns copies of the dates", () => {
    const email = restore({ sentAt: SENT_AT });
    email.nextAttemptAt.setFullYear(1999);
    email.sentAt?.setFullYear(1999);
    expect(email.nextAttemptAt.getTime()).toBe(NEXT_AT.getTime());
    expect(email.sentAt?.getTime()).toBe(SENT_AT.getTime());
  });
});
