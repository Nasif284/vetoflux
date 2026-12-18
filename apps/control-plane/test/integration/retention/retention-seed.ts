import type { PrismaClient } from "../../../src/generated/prisma/client.ts";

export const USER_ID = "0190a1b2-0000-7000-8000-00000000000a";
export const WORKSPACE_ID = "0190a1b2-0000-7000-8000-0000000000aa";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

export function daysAgo(now: Date, days: number): Date {
  return new Date(now.getTime() - days * DAY_MS);
}

export function hoursAgo(now: Date, hours: number): Date {
  return new Date(now.getTime() - hours * HOUR_MS);
}

export function rowId(n: number): string {
  return `0190a1b2-0000-7000-8000-${String(n).padStart(12, "0")}`;
}

export function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

export async function idsOf(db: PrismaClient, table: string): Promise<string[]> {
  // Security: the table name comes from this file's callers, never from input.
  const rows = await db.$queryRawUnsafe<{ id: string }[]>(
    `SELECT id::text AS id FROM ${table} ORDER BY id`,
  );
  return rows.map((row) => row.id);
}

export async function resetRetentionTables(admin: PrismaClient): Promise<void> {
  await admin.$executeRaw`
    TRUNCATE invites, signup_requests, idempotency_keys, email_outbox, rate_limit_counters,
      workspaces, users CASCADE`;
  await admin.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at, version)
    VALUES (${USER_ID}::uuid, 'alice@example.com'::citext, 'Alice', 'stamp', now(), now(), 1)`;
  await admin.$executeRaw`
    INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
    VALUES (${WORKSPACE_ID}::uuid, 'workspace-a', 'A', 'active', ${USER_ID}::uuid, now())`;
}

export function seedSignupRequest(admin: PrismaClient, id: string, createdAt: Date) {
  const expiresAt = new Date(createdAt.getTime() + 30 * 60 * 1000);
  return admin.$executeRaw`
    INSERT INTO signup_requests (id, email, token_hash, expires_at, created_at)
    VALUES (${id}::uuid, ${`${id}@example.com`}::citext, sha256(${id}::bytea),
            ${expiresAt}::timestamptz, ${createdAt}::timestamptz)`;
}

export interface InviteTimes {
  expiresAt: Date;
  acceptedAt: Date | null;
}

export function seedInvite(admin: PrismaClient, id: string, times: InviteTimes) {
  const createdAt = new Date(times.expiresAt.getTime() - 6 * DAY_MS);
  const acceptedBy = times.acceptedAt === null ? null : USER_ID;
  return admin.$executeRaw`
    INSERT INTO invites (id, workspace_id, email, role, token_hash, expires_at, accepted_at,
                         accepted_by, created_by, created_at)
    VALUES (${id}::uuid, ${WORKSPACE_ID}::uuid, ${`${id}@example.com`}::citext, 'viewer',
            sha256(${id}::bytea), ${times.expiresAt}::timestamptz,
            ${times.acceptedAt}::timestamptz, ${acceptedBy}::uuid, ${USER_ID}::uuid,
            ${createdAt}::timestamptz)`;
}

export interface EmailTimes {
  status: "queued" | "sent" | "failed";
  sentAt?: Date | null;
  nextAttemptAt: Date;
}

export function seedEmail(admin: PrismaClient, id: string, times: EmailTimes) {
  const sentAt = times.sentAt ?? null;
  const queued = times.status === "queued";
  return admin.$executeRaw`
    INSERT INTO email_outbox (id, to_email, template, payload_enc, status, sent_at, next_attempt_at,
                              created_at)
    VALUES (${id}::uuid, 'someone@example.com'::citext, 'password_reset',
            CASE WHEN ${queued}::boolean THEN decode('00', 'hex') END, ${times.status},
            ${sentAt}::timestamptz, ${times.nextAttemptAt}::timestamptz,
            ${times.nextAttemptAt}::timestamptz)`;
}

export function seedIdempotencyKey(admin: PrismaClient, id: string, expiresAt: Date) {
  const createdAt = new Date(expiresAt.getTime() - HOUR_MS);
  return admin.$executeRaw`
    INSERT INTO idempotency_keys (id, user_id, scope, key, request_hash, created_at, expires_at)
    VALUES (${id}::uuid, ${USER_ID}::uuid, 'create_workspace', ${`key-${id}`},
            decode(repeat('00', 32), 'hex'), ${createdAt}::timestamptz, ${expiresAt}::timestamptz)`;
}

export function seedRateLimitWindow(admin: PrismaClient, n: number, windowStart: Date) {
  // key_hash must be exactly 32 bytes; hits must be at least 1 (table CHECK constraints).
  return admin.$executeRaw`
    INSERT INTO rate_limit_counters (key_hash, window_start, hits)
    VALUES (sha256(${`rate-limit-${String(n)}`}::bytea), ${windowStart}::timestamptz, 1)`;
}
