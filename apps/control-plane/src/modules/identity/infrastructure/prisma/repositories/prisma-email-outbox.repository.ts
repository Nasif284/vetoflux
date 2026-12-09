import { seal } from "@vetoflux/crypto";
import type { TransactionClient } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  EmailOutboxRepository,
  ExistingAccountEmail,
  SignupEmail,
  VerificationEmail,
} from "../../../application/ports/repositories/email-outbox.repository.port.ts";
import type { EmailAddress } from "../../../domain/value-objects/email-address.value-object.ts";

const PAYLOAD_KEY_BYTES = 32;
const VERIFY_TEMPLATE = "email_verify";
const SIGNUP_CONTINUE_TEMPLATE = "signup_continue";
const SIGNUP_EXISTING_ACCOUNT_TEMPLATE = "signup_existing_account";

export interface EmailOutboxSettings {
  /** AES-256-GCM key for `payload_enc` (spec §12 Q15). */
  payloadKey: Uint8Array;
  /** Makes the row id (UUIDv7). */
  newId: () => string;
}

/**
 * Queues account emails in the caller's transaction. The payload, which may hold a one-time
 * link, is stored only encrypted: `payload_enc` = 12-byte nonce || ciphertext with its tag.
 */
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

  enqueueVerificationEmail(email: VerificationEmail): Promise<void> {
    return this.#enqueue(VERIFY_TEMPLATE, email.toEmail, { verify_url: email.verifyUrl });
  }

  enqueueSignupEmail(email: SignupEmail): Promise<void> {
    return this.#enqueue(SIGNUP_CONTINUE_TEMPLATE, email.toEmail, { signup_url: email.signupUrl });
  }

  enqueueExistingAccountEmail(email: ExistingAccountEmail): Promise<void> {
    return this.#enqueue(SIGNUP_EXISTING_ACCOUNT_TEMPLATE, email.toEmail, {
      login_url: email.loginUrl,
    });
  }

  async #enqueue(
    template: string,
    toEmail: EmailAddress,
    payload: Record<string, string>,
  ): Promise<void> {
    const id = this.#newId();
    const plaintext = new TextEncoder().encode(JSON.stringify(payload));
    // Security: the associated data binds the ciphertext to this row and template, so a payload
    // copied into another row, or read as another template, does not decrypt.
    const associatedData = new TextEncoder().encode(`${id}|${template}`);
    const sealed = seal(this.#payloadKey, plaintext, associatedData);
    const payloadEnc = new Uint8Array(sealed.nonce.length + sealed.ciphertext.length);
    payloadEnc.set(sealed.nonce, 0);
    payloadEnc.set(sealed.ciphertext, sealed.nonce.length);

    // createMany, not create: create reads the row back (INSERT … RETURNING), and s4_app has no
    // SELECT on the outbox, so it can never read a queued link.
    await this.#tx.emailOutbox.createMany({
      data: [
        {
          id,
          workspaceId: null,
          toEmail: toEmail.value,
          template,
          payloadEnc,
          status: "queued",
        },
      ],
    });
  }
}
