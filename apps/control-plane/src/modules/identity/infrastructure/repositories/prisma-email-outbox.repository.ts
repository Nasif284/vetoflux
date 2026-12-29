import { sealEmailPayload } from "../../../../shared/infrastructure/email/email-payload-codec.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IEmailOutboxRepository,
  IExistingAccountEmail,
  IPasswordResetEmail,
  ISignupEmail,
} from "../../application/ports/repositories/email-outbox.repository.port.ts";
import type { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { EmailTemplates } from "../../../../shared/domain/enums/email-template.enum.ts";
import { OutboundEmailStatuses } from "../../../../shared/domain/enums/outbound-email-status.enum.ts";

const PAYLOAD_KEY_BYTES = 32;

export interface IEmailOutboxSettings {
  payloadKey: Uint8Array;
  newId: () => string;
}

export class PrismaEmailOutboxRepository implements IEmailOutboxRepository {
  readonly #tx: TransactionClient;
  readonly #payloadKey: Uint8Array;
  readonly #newId: () => string;

  constructor(tx: TransactionClient, settings: IEmailOutboxSettings) {
    if (settings.payloadKey.length !== PAYLOAD_KEY_BYTES) {
      throw new Error(`Email payload key must be ${String(PAYLOAD_KEY_BYTES)} bytes.`);
    }
    this.#tx = tx;
    this.#payloadKey = settings.payloadKey;
    this.#newId = settings.newId;
  }

  enqueueSignupEmail(email: ISignupEmail): Promise<void> {
    return this.#enqueue(EmailTemplates.SIGNUP_CONTINUE, email.toEmail, {
      signup_url: email.signupUrl,
      link_expires_at: email.linkExpiresAt.toISOString(),
    });
  }

  enqueueExistingAccountEmail(email: IExistingAccountEmail): Promise<void> {
    return this.#enqueue(EmailTemplates.SIGNUP_EXISTING_ACCOUNT, email.toEmail, {
      login_url: email.loginUrl,
      link_expires_at: email.linkExpiresAt.toISOString(),
    });
  }

  enqueuePasswordResetEmail(email: IPasswordResetEmail): Promise<void> {
    return this.#enqueue(EmailTemplates.PASSWORD_RESET, email.toEmail, {
      reset_url: email.resetUrl,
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
