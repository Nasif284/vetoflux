import type { PrismaClient } from "../../../../generated/prisma/client.ts";
import type { IRetentionRepository } from "../../application/ports/repositories/retention.repository.port.ts";

export class PrismaRetentionRepository implements IRetentionRepository {
  readonly #prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.#prisma = prisma;
  }

  deleteSignupRequestsCreatedBefore(cutoff: Date, limit: number): Promise<number> {
    return this.#prisma.$executeRaw`
      DELETE FROM signup_requests WHERE id IN (
        SELECT id FROM signup_requests
        WHERE created_at < ${cutoff}::timestamptz
        LIMIT ${limit}::int)`;
  }

  deleteInvitesFinishedBefore(cutoff: Date, limit: number): Promise<number> {
    return this.#prisma.$executeRaw`
      DELETE FROM invites WHERE id IN (
        SELECT id FROM invites
        WHERE (accepted_at IS NOT NULL AND accepted_at < ${cutoff}::timestamptz)
           OR (accepted_at IS NULL AND expires_at < ${cutoff}::timestamptz)
        LIMIT ${limit}::int)`;
  }

  deleteEmailsFinishedBefore(cutoff: Date, limit: number): Promise<number> {
    return this.#prisma.$executeRaw`
      DELETE FROM email_outbox WHERE id IN (
        SELECT id FROM email_outbox
        WHERE (status = 'sent' AND sent_at < ${cutoff}::timestamptz)
           OR (status = 'failed' AND next_attempt_at < ${cutoff}::timestamptz)
        LIMIT ${limit}::int)`;
  }

  deleteIdempotencyKeysExpiredBefore(cutoff: Date, limit: number): Promise<number> {
    return this.#prisma.$executeRaw`
      DELETE FROM idempotency_keys WHERE id IN (
        SELECT id FROM idempotency_keys
        WHERE expires_at < ${cutoff}::timestamptz
        LIMIT ${limit}::int)`;
  }

  // s4_system may read only window_start, so a batch is whole windows: a window can pass `limit`.
  deleteRateLimitWindowsStartedBefore(cutoff: Date, limit: number): Promise<number> {
    return this.#prisma.$executeRaw`
      DELETE FROM rate_limit_counters WHERE window_start IN (
        SELECT DISTINCT window_start FROM rate_limit_counters
        WHERE window_start < ${cutoff}::timestamptz
        ORDER BY window_start
        LIMIT ${limit}::int)`;
  }

  // An unsent event has no published_at, so it never matches; the table's policy says the same.
  deleteOutboxEventsPublishedBefore(cutoff: Date, limit: number): Promise<number> {
    return this.#prisma.$executeRaw`
      DELETE FROM outbox_events WHERE id IN (
        SELECT id FROM outbox_events
        WHERE published_at < ${cutoff}::timestamptz
        LIMIT ${limit}::int)`;
  }
}
