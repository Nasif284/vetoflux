import type { PrismaClient } from "../../../../../generated/prisma/client.ts";
import type { RetentionRepository } from "../../../application/ports/repositories/retention.repository.port.ts";

/**
 * Deletes as the s4_system login, outside any app.* context. Security: its policies repeat each
 * age rule, so even a wrong cutoff here cannot delete a row the database still protects.
 * Each call is one statement: a batch of ids picked by the subquery, then deleted.
 */
export class PrismaRetentionRepository implements RetentionRepository {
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
}
