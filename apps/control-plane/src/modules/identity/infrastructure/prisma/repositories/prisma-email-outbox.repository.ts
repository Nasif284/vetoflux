import { seal } from "@vetoflux/crypto";
import { DomainError } from "@vetoflux/errors";
import type { TransactionClient } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  EmailOutboxRepository,
  ExistingAccountEmail,
  SignupEmail,
  VerificationEmail,
} from "../../../application/ports/repositories/email-outbox.repository.port.ts";

const PAYLOAD_KEY_BYTES = 32;
const VERIFY_TEMPLATE = "email_verify";

export interface EmailOutboxSettings {
  /** AES-256-GCM key for `payload_enc` (spec §12 Q15). */
  payloadKey: Uint8Array;
  /** Makes the row id (UUIDv7). */
  newId: () => string;
}

/**
 * Queues account emails in the caller's RLS transaction. The payload, which holds the one-time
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

  // TODO(docs/specs/s4-sign-in.md step 45): store the row once the migration allows the template.
  // Security: until then it fails closed, so no sign-up email is ever reported as queued.
  enqueueSignupEmail(_email: SignupEmail): Promise<void> {
    return Promise.reject(new DomainError("VF_INTERNAL", "Sign-up emails are not available yet."));
  }

  // TODO(docs/specs/s4-sign-in.md step 45): store the row once the migration allows the template.
  enqueueExistingAccountEmail(_email: ExistingAccountEmail): Promise<void> {
    return Promise.reject(new DomainError("VF_INTERNAL", "Sign-up emails are not available yet."));
  }

  async enqueueVerificationEmail(email: VerificationEmail): Promise<void> {
    const id = this.#newId();
    const payload = new TextEncoder().encode(JSON.stringify({ verify_url: email.verifyUrl }));
    // Security: the associated data binds the ciphertext to this row and template, so a payload
    // copied into another row, or read as another template, does not decrypt.
    const associatedData = new TextEncoder().encode(`${id}|${VERIFY_TEMPLATE}`);
    const sealed = seal(this.#payloadKey, payload, associatedData);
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
          toEmail: email.toEmail.value,
          template: VERIFY_TEMPLATE,
          payloadEnc,
          status: "queued",
        },
      ],
    });
  }
}
