import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryOutboundEmailRepository } from "../../../../../test/fakes/email-delivery/repositories/in-memory-outbound-email.repository.ts";
import { InMemoryEmailDeliveryTransaction } from "../../../../../test/fakes/email-delivery/services/in-memory-email-delivery-transaction.ts";
import { RecordingEmailSender } from "../../../../../test/fakes/email-delivery/services/recording-email-sender.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import {
  OutboundEmail,
  type EmailFailureCategory,
} from "../../domain/entities/outbound-email.entity.ts";
import { EmailComposer } from "../../domain/services/email-composer.ts";
import { RetryPolicy } from "../../domain/services/retry-policy.ts";
import { EmailPayload } from "../../domain/value-objects/email-payload.value-object.ts";
import { EmailTemplate } from "../../domain/value-objects/email-template.value-object.ts";
import { DeliverQueuedEmails } from "./deliver-queued-emails.use-case.ts";

const NOW = new Date("2026-12-08T10:00:00Z");
const MINUTE_MS = 60 * 1000;
const ORIGIN = "https://app.vetoflux.test";
const LINK = "https://app.vetoflux.test/invite#token=abc-secret-token";
const ID_1 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fa1";
const ID_2 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fa2";
const ID_3 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fa3";
const ID_4 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fa4";

function payload(linkExpiresAt = new Date("2026-12-15T10:00:00Z")): EmailPayload {
  return EmailPayload.create({
    template: EmailTemplate.create("invite"),
    link: LINK,
    linkExpiresAt,
    dashboardOrigin: ORIGIN,
    workspaceName: "Acme",
    inviterName: "Grace",
  });
}

function queuedEmail(
  overrides: {
    id?: string;
    attempts?: number;
    nextAttemptAt?: Date;
    to?: string;
    lastError?: EmailFailureCategory | null;
  } = {},
): OutboundEmail {
  return OutboundEmail.restore({
    id: overrides.id ?? ID_1,
    template: EmailTemplate.create("invite"),
    toEmail: EmailAddress.create(overrides.to ?? "ada@example.com"),
    status: "queued",
    attempts: overrides.attempts ?? 0,
    nextAttemptAt: overrides.nextAttemptAt ?? new Date(NOW.getTime() - MINUTE_MS),
    lastError: overrides.lastError ?? null,
    providerMessageId: null,
    sentAt: null,
  });
}

function setup() {
  const repository = new InMemoryOutboundEmailRepository();
  const transaction = new InMemoryEmailDeliveryTransaction(repository);
  const sender = new RecordingEmailSender();
  const clock = new FixedClock(NOW);
  const useCase = new DeliverQueuedEmails({
    transaction,
    sender,
    composer: new EmailComposer(),
    retryPolicy: new RetryPolicy(),
    clock,
  });
  return { repository, transaction, sender, clock, useCase };
}

function stored(repository: InMemoryOutboundEmailRepository, id: string) {
  const row = repository.rows.get(id);
  if (row === undefined) {
    throw new Error(`row ${id} missing`);
  }
  return row;
}

describe("DeliverQueuedEmails", () => {
  it("marks an unreadable payload failed and never calls the sender", async () => {
    const { repository, sender, useCase } = setup();
    repository.add(queuedEmail({ attempts: 2 }), null);

    const result = await useCase.execute({ max: 10 });

    expect(result).toEqual({ sent: 0, retried: 0, failed: 1, linkOffOrigin: 0 });
    expect(sender.sent).toEqual([]);
    const { email } = stored(repository, ID_1);
    expect(email.status).toBe("failed");
    expect(email.lastError).toBe("payload_unreadable");
    expect(email.attempts).toBe(2);
  });

  // Review fix: one row the worker cannot load used to roll back and be claimed again on every
  // poll, so it blocked every email behind it (spec §7: an unreadable row is never retried).
  it("marks a row it cannot load failed (row_invalid) and goes on to the next email", async () => {
    const { repository, sender, useCase } = setup();
    repository.addInvalidRow(ID_1, new Date(NOW.getTime() - 2000));
    repository.add(queuedEmail({ id: ID_2 }), payload());

    const result = await useCase.execute({ max: 10 });

    expect(result).toEqual({ sent: 1, retried: 0, failed: 1, linkOffOrigin: 0 });
    expect(repository.invalidRows.get(ID_1)).toEqual({
      nextAttemptAt: new Date(NOW.getTime() - 2000),
      status: "failed",
    });
    expect(sender.sent.map((email) => email.messageId)).toEqual([ID_2]);
  });

  // Review fix: a worker whose DASHBOARD_ORIGIN differs from the API's sees every link as off
  // origin. That is a config fault the operator can fix, so the row is kept for a later attempt
  // instead of being failed and having its payload cleared at once.
  it("on a link off the dashboard origin keeps the row queued for a later attempt", async () => {
    const { repository, sender, useCase } = setup();
    repository.add(queuedEmail(), "link_off_origin");

    const result = await useCase.execute({ max: 10 });

    expect(result).toEqual({ sent: 0, retried: 1, failed: 0, linkOffOrigin: 1 });
    expect(sender.sent).toEqual([]);
    const row = stored(repository, ID_1);
    expect(row.email.status).toBe("queued");
    expect(row.email.lastError).toBe("link_off_origin");
    expect(row.email.attempts).toBe(1);
    expect(row.email.nextAttemptAt).toEqual(new Date(NOW.getTime() + MINUTE_MS));
    expect(row.payload).toBe("link_off_origin");
  });

  it("fails a link off the dashboard origin once its attempts run out", async () => {
    const { repository, useCase } = setup();
    repository.add(queuedEmail({ attempts: 7 }), "link_off_origin");

    const result = await useCase.execute({ max: 10 });

    expect(result).toEqual({ sent: 0, retried: 0, failed: 1, linkOffOrigin: 1 });
    const row = stored(repository, ID_1);
    expect(row.email.status).toBe("failed");
    expect(row.email.lastError).toBe("link_off_origin");
    expect(row.payload).toBeNull();
  });

  it("marks an expired link failed (link_expired) and never calls the sender", async () => {
    const { repository, sender, useCase } = setup();
    repository.add(queuedEmail({ attempts: 1 }), payload(new Date(NOW.getTime() - 1000)));

    const result = await useCase.execute({ max: 10 });

    expect(result).toEqual({ sent: 0, retried: 0, failed: 1, linkOffOrigin: 0 });
    expect(sender.sent).toEqual([]);
    const row = stored(repository, ID_1);
    expect(row.email.status).toBe("failed");
    expect(row.email.lastError).toBe("link_expired");
    expect(row.email.attempts).toBe(1);
    expect(row.payload).toBeNull();
  });

  it("treats a link that expires exactly now as expired", async () => {
    const { repository, sender, useCase } = setup();
    repository.add(queuedEmail(), payload(new Date(NOW.getTime())));

    const result = await useCase.execute({ max: 10 });

    expect(result).toEqual({ sent: 0, retried: 0, failed: 1, linkOffOrigin: 0 });
    expect(sender.sent).toEqual([]);
    expect(stored(repository, ID_1).email.lastError).toBe("link_expired");
  });

  it("on a sender timeout keeps the row queued, increments attempts and sets next_attempt_at", async () => {
    const { repository, sender, useCase } = setup();
    repository.add(queuedEmail(), payload());
    sender.failNext("timeout");

    const result = await useCase.execute({ max: 10 });

    expect(result).toEqual({ sent: 0, retried: 1, failed: 0, linkOffOrigin: 0 });
    const row = stored(repository, ID_1);
    expect(row.email.status).toBe("queued");
    expect(row.email.attempts).toBe(1);
    expect(row.email.lastError).toBe("timeout");
    expect(row.email.nextAttemptAt).toEqual(new Date(NOW.getTime() + MINUTE_MS));
    expect(row.payload).not.toBeNull();
  });

  it("backs off longer after the second failure", async () => {
    const { repository, sender, useCase } = setup();
    repository.add(queuedEmail({ attempts: 1 }), payload());
    sender.failNext("timeout");

    await useCase.execute({ max: 10 });

    const { email } = stored(repository, ID_1);
    expect(email.attempts).toBe(2);
    expect(email.nextAttemptAt).toEqual(new Date(NOW.getTime() + 2 * MINUTE_MS));
  });

  it("records provider_unavailable when the provider is unavailable", async () => {
    const { repository, sender, useCase } = setup();
    repository.add(queuedEmail(), payload());
    sender.failNext("unavailable");

    const result = await useCase.execute({ max: 10 });

    expect(result).toEqual({ sent: 0, retried: 1, failed: 0, linkOffOrigin: 0 });
    const { email } = stored(repository, ID_1);
    expect(email.status).toBe("queued");
    expect(email.attempts).toBe(1);
    expect(email.lastError).toBe("provider_unavailable");
    expect(email.nextAttemptAt).toEqual(new Date(NOW.getTime() + MINUTE_MS));
  });

  it("marks the row failed after the last attempt", async () => {
    const { repository, sender, useCase } = setup();
    repository.add(queuedEmail({ attempts: 7 }), payload());
    sender.failNext("timeout");

    const result = await useCase.execute({ max: 10 });

    expect(result).toEqual({ sent: 0, retried: 0, failed: 1, linkOffOrigin: 0 });
    const row = stored(repository, ID_1);
    expect(row.email.status).toBe("failed");
    expect(row.email.attempts).toBe(8);
    expect(row.email.lastError).toBe("timeout");
    expect(row.payload).toBeNull();
  });

  it("marks a rejected address failed without retry", async () => {
    const { repository, sender, useCase } = setup();
    repository.add(queuedEmail({ attempts: 3 }), payload());
    sender.failNext("reject");

    const result = await useCase.execute({ max: 10 });

    expect(result).toEqual({ sent: 0, retried: 0, failed: 1, linkOffOrigin: 0 });
    expect(sender.sent).toHaveLength(1);
    const row = stored(repository, ID_1);
    expect(row.email.status).toBe("failed");
    expect(row.email.attempts).toBe(4);
    expect(row.email.lastError).toBe("provider_rejected");
    expect(row.payload).toBeNull();
  });

  it("stores a category code in last_error, never the sender's message", async () => {
    const { repository, sender, useCase } = setup();
    repository.add(queuedEmail({ to: "ada@example.com" }), payload());
    sender.failNext("crash");

    const result = await useCase.execute({ max: 10 });

    // A plain Error counts as an attempt too, so a bug cannot re-claim the row forever.
    expect(result).toEqual({ sent: 0, retried: 1, failed: 0, linkOffOrigin: 0 });
    const { email } = stored(repository, ID_1);
    expect(email.status).toBe("queued");
    expect(email.attempts).toBe(1);
    expect(email.lastError).toBe("provider_unavailable");
    expect(email.nextAttemptAt).toEqual(new Date(NOW.getTime() + MINUTE_MS));
    const dump = JSON.stringify(email) + String(email.lastError) + String(email.providerMessageId);
    expect(dump).not.toContain("ada@example.com");
    expect(dump).not.toContain("550");
  });

  it("on success marks sent, stores the provider id and clears the payload", async () => {
    const { repository, useCase } = setup();
    repository.add(queuedEmail({ attempts: 1 }), payload());

    const result = await useCase.execute({ max: 10 });

    expect(result).toEqual({ sent: 1, retried: 0, failed: 0, linkOffOrigin: 0 });
    const row = stored(repository, ID_1);
    expect(row.email.status).toBe("sent");
    expect(row.email.providerMessageId).toBe("provider-1");
    expect(row.email.attempts).toBe(2);
    expect(row.email.sentAt).toEqual(NOW);
    expect(row.payload).toBeNull();
  });

  it("uses the row id as the message id and sends the composed email to the row's address", async () => {
    const { repository, sender, useCase } = setup();
    repository.add(queuedEmail({ to: "ada@example.com" }), payload());

    await useCase.execute({ max: 10 });

    const composed = new EmailComposer().compose(payload());
    expect(sender.sent).toHaveLength(1);
    const call = sender.sent[0];
    expect(call?.messageId).toBe(ID_1);
    expect(call?.to.value).toBe("ada@example.com");
    expect(call?.subject).toBe(composed.subject);
    expect(call?.text).toBe(composed.text);
    expect(call?.text).toContain(LINK);
  });

  it("stops when nothing is due", async () => {
    const { repository, transaction, sender, useCase } = setup();
    repository.add(queuedEmail({ nextAttemptAt: new Date(NOW.getTime() + MINUTE_MS) }), payload());

    const result = await useCase.execute({ max: 10 });

    expect(result).toEqual({ sent: 0, retried: 0, failed: 0, linkOffOrigin: 0 });
    expect(sender.sent).toEqual([]);
    expect(transaction.opened).toBe(1);
    const { email } = stored(repository, ID_1);
    expect(email.status).toBe("queued");
    expect(email.attempts).toBe(0);
  });

  it("handles up to max emails per batch and leaves the rest queued", async () => {
    const { repository, sender, useCase } = setup();
    repository.add(
      queuedEmail({ id: ID_1, nextAttemptAt: new Date(NOW.getTime() - 4000) }),
      payload(),
    );
    repository.add(
      queuedEmail({ id: ID_2, nextAttemptAt: new Date(NOW.getTime() - 3000) }),
      payload(),
    );
    repository.add(
      queuedEmail({ id: ID_3, nextAttemptAt: new Date(NOW.getTime() - 2000) }),
      payload(),
    );

    const result = await useCase.execute({ max: 2 });

    expect(result).toEqual({ sent: 2, retried: 0, failed: 0, linkOffOrigin: 0 });
    expect(sender.sent.map((email) => email.messageId)).toEqual([ID_1, ID_2]);
    expect(stored(repository, ID_1).email.status).toBe("sent");
    expect(stored(repository, ID_2).email.status).toBe("sent");
    expect(stored(repository, ID_3).email.status).toBe("queued");
    expect(stored(repository, ID_3).email.attempts).toBe(0);
  });

  it("counts sent, retried and failed across a mixed batch", async () => {
    const { repository, sender, useCase } = setup();
    repository.add(
      queuedEmail({ id: ID_1, nextAttemptAt: new Date(NOW.getTime() - 4000) }),
      payload(),
    );
    repository.add(
      queuedEmail({ id: ID_2, nextAttemptAt: new Date(NOW.getTime() - 3000) }),
      payload(),
    );
    repository.add(
      queuedEmail({ id: ID_3, nextAttemptAt: new Date(NOW.getTime() - 2000) }),
      payload(),
    );
    repository.add(
      queuedEmail({ id: ID_4, nextAttemptAt: new Date(NOW.getTime() - 1000) }),
      payload(),
    );
    sender.failNext("accept", "reject", "timeout", "accept");

    const result = await useCase.execute({ max: 10 });

    expect(result).toEqual({ sent: 2, retried: 1, failed: 1, linkOffOrigin: 0 });
    expect(stored(repository, ID_1).email.status).toBe("sent");
    expect(stored(repository, ID_2).email.status).toBe("failed");
    expect(stored(repository, ID_3).email.status).toBe("queued");
    expect(stored(repository, ID_4).email.status).toBe("sent");
    // One transaction per email, plus the one that finds nothing due.
    expect(sender.sent).toHaveLength(4);
  });

  it.each([0, 1.5])(
    "rejects max %s with VF_VALIDATION_FAILED and opens no transaction",
    async (max) => {
      const { repository, transaction, sender, useCase } = setup();
      repository.add(queuedEmail(), payload());

      const error: unknown = await useCase.execute({ max }).then(
        () => null,
        (rejection: unknown) => rejection,
      );

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("VF_VALIDATION_FAILED");
      expect(transaction.opened).toBe(0);
      expect(sender.sent).toEqual([]);
      expect(stored(repository, ID_1).email.status).toBe("queued");
    },
  );

  it("rejects when the repository fails, and sends nothing", async () => {
    const { repository, sender, useCase } = setup();
    repository.add(queuedEmail(), payload());
    const failure = new Error("database down");
    repository.failWith(failure);

    await expect(useCase.execute({ max: 10 })).rejects.toBe(failure);

    expect(sender.sent).toEqual([]);
    expect(stored(repository, ID_1).email.status).toBe("queued");
    expect(stored(repository, ID_1).email.attempts).toBe(0);
  });
});
