import { sealWithAad, type KeyProvider } from "@vetoflux/crypto";
import type { EmailOutbox, OutboxEmail } from "../../application/ports/email-outbox.ts";
import type { IdGenerator } from "../../application/ports/id-generator.ts";
import type { UnitOfWorkScope } from "./unit-of-work-scope.ts";

/**
 * The associated data sealed with each payload: the table and the row's ID. A payload copied
 * into another row then fails to decrypt there, so one person's link cannot be sent to
 * someone else by moving ciphertext around. The Day 3 sending worker opens it with the same.
 */
export function outboxAssociatedData(rowId: string): Uint8Array {
  return new TextEncoder().encode(`email_outbox:${rowId}`);
}

/** Queues emails in the same transaction as the change that causes them. */
export class PrismaEmailOutbox implements EmailOutbox {
  readonly #scope: UnitOfWorkScope;
  readonly #ids: IdGenerator;
  readonly #keys: KeyProvider;

  constructor(scope: UnitOfWorkScope, ids: IdGenerator, keys: KeyProvider) {
    this.#scope = scope;
    this.#ids = ids;
    this.#keys = keys;
  }

  async enqueue(email: OutboxEmail): Promise<void> {
    const tx = this.#scope.tx;
    const id = this.#ids.next();

    // The payload holds a one-time link, so it is stored only encrypted (spec Q5).
    const key = await this.#keys.dataKey();
    const plaintext = new TextEncoder().encode(JSON.stringify(email.payload));
    const sealed = sealWithAad(key, plaintext, outboxAssociatedData(id));
    key.fill(0); // our own copy (KeyProvider hands out copies); wipe it once used
    plaintext.fill(0);

    // A plain INSERT with no RETURNING: s4_app may add account emails (workspace_id NULL) but
    // has no SELECT on this table, so it can never read a queued link back (spec Q14).
    await tx.$executeRaw`
      INSERT INTO email_outbox (id, workspace_id, to_email, template, payload_enc)
      VALUES (${id}::uuid, NULL, ${email.toEmail.value}, ${email.template}, ${sealed})`;
  }
}
