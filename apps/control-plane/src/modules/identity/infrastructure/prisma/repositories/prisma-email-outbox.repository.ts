import { sealEmailPayload } from "../../../../../shared/infrastructure/email/email-payload-codec.ts";
import type { TransactionClient } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  EmailOutboxRepository,
  ExistingAccountEmail,
  SignupEmail,
} from "../../../application/ports/repositories/email-outbox.repository.port.ts";
import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { EmailTemplates } from "../../../../../shared/domain/enums/email-template.enum.ts";
import { OutboundEmailStatuses } from "../../../../../shared/domain/enums/outbound-email-status.enum.ts";

const PAYLOAD_KEY_BYTES = 32;

export interface EmailOutboxSettings {
  /** AES-256-GCM key for `payload_enc` (spec §12 Q15). */
  payloadKey: Uint8Array;
  /** Makes the row id (UUIDv7). */
  newId: () => string;
}

/** Queues account emails in the caller's transaction; payloads are stored only encrypted. */
export class PrismaEmailOutboxRepository implements EmailOutboxRepository {
  readonly #tx: TransactionClient;
  readonly #payloadKey: Uint8Array;
  readonly #newId: () => string;

  constructor(tx: TransactionClient, settings: EmailOutboxSettings) {
    if (settings.payloadKey.length !== PAYLOAD_KEY_BYTES) {
      throw new Error(`Email payload key must be ${String(PAYLOAD_KEY_BYTES)} bytes.`);
    }
    this.#tx = tx;
    this.#payloadKey = settings.payloadKey;
    this.#newId = settings.newId;
  }

  enqueueSignupEmail(email: SignupEmail): Promise<void> {
    // link_expires_at lets the worker refuse to send a dead link (spec s4-workspaces Q20).
    return this.#enqueue(EmailTemplates.SIGNUP_CONTINUE, email.toEmail, {
      signup_url: email.signupUrl,
      link_expires_at: email.linkExpiresAt.toISOString(),
    });
  }

  enqueueExistingAccountEmail(email: ExistingAccountEmail): Promise<void> {
    return this.#enqueue(EmailTemplates.SIGNUP_EXISTING_ACCOUNT, email.toEmail, {
      login_url: email.loginUrl,
      link_expires_at: email.linkExpiresAt.toISOString(),
    });
  }

  async #enqueue(
    template: string,
    toEmail: EmailAddress,
    payload: Record<string, string>,
  ): Promise<void> {
    const id = this.#newId();
    const payloadEnc = sealEmailPayload(this.#payloadKey, { rowId: id, template }, payload);

    // createMany, not create: create reads the row back, and s4_app has no SELECT on the outbox.
    await this.#tx.emailOutbox.createMany({
      data: [
        {
          id,
          workspaceId: null,
          toEmail: toEmail.value,
          template,
          payloadEnc,
          status: OutboundEmailStatuses.QUEUED,
        },
      ],
    });
  }
}
