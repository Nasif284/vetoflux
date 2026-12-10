import { DomainError } from "@vetoflux/errors";
import { openEmailPayload } from "../../../../../shared/infrastructure/email/email-payload-codec.ts";
import type { TransactionClient } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  ClaimedEmail,
  InvalidEmailRow,
  OutboundEmailRepository,
  PayloadProblem,
} from "../../../application/ports/repositories/outbound-email.repository.port.ts";
import type { OutboundEmail } from "../../../domain/entities/outbound-email.entity.ts";
import { EmailPayload } from "../../../domain/value-objects/email-payload.value-object.ts";
import type {
  EmailTemplate,
  EmailTemplateName,
} from "../../../domain/value-objects/email-template.value-object.ts";
import { OutboundEmailMapper, type OutboundEmailRow } from "../mappers/outbound-email.mapper.ts";

const PAYLOAD_KEY_BYTES = 32;

// The payload key that holds each template's link, as the API writes it (s4-sign-in §3.6,
// s4-workspaces §3.7). password_reset has no writer yet, so its rows are never readable.
const LINK_KEYS: Readonly<Record<EmailTemplateName, string | null>> = {
  invite: "invite_url",
  signup_continue: "signup_url",
  signup_existing_account: "login_url",
  password_reset: null,
};

export interface OutboundEmailSettings {
  /** AES-256-GCM key for `payload_enc`, the same key the API seals with (32 bytes). */
  payloadKey: Uint8Array;
  /** The dashboard's origin; a payload link on any other origin is unreadable. */
  dashboardOrigin: string;
}

/**
 * Claims and updates `email_outbox` rows for the worker, in the caller's transaction, as the
 * worker's own login. Opens each payload through the shared email payload codec.
 */
export class PrismaOutboundEmailRepository implements OutboundEmailRepository {
  readonly #tx: TransactionClient;
  readonly #settings: OutboundEmailSettings;

  constructor(tx: TransactionClient, settings: OutboundEmailSettings) {
    if (settings.payloadKey.length !== PAYLOAD_KEY_BYTES) {
      throw new Error(`Email payload key must be ${String(PAYLOAD_KEY_BYTES)} bytes.`);
    }
    this.#tx = tx;
    this.#settings = settings;
  }

  async claimNextDue(now: Date): Promise<ClaimedEmail | InvalidEmailRow | null> {
    // Security: SKIP LOCKED passes over a row another worker holds, so two workers never claim
    // (and send) the same email; FOR UPDATE keeps the row locked until this transaction ends.
    const rows = await this.#tx.$queryRaw<OutboundEmailRow[]>`
      SELECT id::text AS "id", template, to_email::text AS "toEmail", status, attempts,
             next_attempt_at AS "nextAttemptAt", last_error AS "lastError",
             provider_message_id AS "providerMessageId", sent_at AS "sentAt",
             payload_enc AS "payloadEnc"
      FROM email_outbox
      WHERE status = 'queued' AND next_attempt_at <= ${now}::timestamptz
      ORDER BY next_attempt_at, created_at
      LIMIT 1
      FOR UPDATE SKIP LOCKED`;
    const row = rows[0];
    if (row === undefined) {
      return null;
    }
    let email: OutboundEmail;
    try {
      email = OutboundEmailMapper.toDomain(row);
    } catch {
      // The row breaks a domain rule. Report only its id; the worker marks it failed.
      return { kind: "invalid_row", id: row.id };
    }
    return {
      kind: "email",
      email,
      payload: this.#openPayload(email.id, email.template, row.payloadEnc),
    };
  }

  async markRowInvalid(id: string): Promise<void> {
    // Only a row still queued may change, as in save(). attempts stays as it is: nothing was sent.
    const { count } = await this.#tx.emailOutbox.updateMany({
      where: { id, status: "queued" },
      data: { status: "failed", lastError: "row_invalid", payloadEnc: null },
    });
    if (count !== 1) {
      throw new Error("The outbound email is no longer queued.");
    }
  }

  async save(email: OutboundEmail): Promise<void> {
    const isQueued = email.status === "queued";
    // Only a row still queued may change (the entity's rule, checked again in the database).
    const { count } = await this.#tx.emailOutbox.updateMany({
      where: { id: email.id, status: "queued" },
      data: {
        status: email.status,
        attempts: email.attempts,
        lastError: email.lastError,
        providerMessageId: email.providerMessageId,
        sentAt: email.sentAt,
        nextAttemptAt: email.nextAttemptAt,
        // Security: a sent or failed row no longer holds the link (spec Q19).
        ...(isQueued ? {} : { payloadEnc: null }),
      },
    });
    if (count !== 1) {
      throw new Error("The outbound email is no longer queued.");
    }
  }

  // A PayloadProblem for any payload that cannot be sent, never a throw.
  #openPayload(
    rowId: string,
    template: EmailTemplate,
    payloadEnc: Uint8Array | null,
  ): EmailPayload | PayloadProblem {
    const linkKey = LINK_KEYS[template.value];
    if (payloadEnc === null || linkKey === null) {
      return "unreadable";
    }
    const fields = openEmailPayload(
      this.#settings.payloadKey,
      { rowId, template: template.value },
      new Uint8Array(payloadEnc),
    );
    const link = fields?.[linkKey];
    const linkExpiresAt = fields?.["link_expires_at"];
    if (fields === null || link === undefined || linkExpiresAt === undefined) {
      return "unreadable";
    }
    try {
      return EmailPayload.create({
        template,
        link,
        linkExpiresAt: new Date(linkExpiresAt),
        dashboardOrigin: this.#settings.dashboardOrigin,
        ...(template.value === "invite"
          ? { workspaceName: fields["workspace_name"], inviterName: fields["inviter_name"] }
          : {}),
      });
    } catch (error) {
      // The payload decrypted, so the API wrote it with this key: a link on another origin most
      // likely means this worker's DASHBOARD_ORIGIN is wrong, which the worker handles apart.
      if (isLinkOffOrigin(error)) {
        return "link_off_origin";
      }
      // Any other refusal (bad date, missing names): unreadable, like a failed decryption.
      return "unreadable";
    }
  }
}

function isLinkOffOrigin(error: unknown): boolean {
  return (
    error instanceof DomainError &&
    (error.details ?? []).some(
      (detail) => detail.field === "link" && detail.rule === "dashboard_origin",
    )
  );
}
