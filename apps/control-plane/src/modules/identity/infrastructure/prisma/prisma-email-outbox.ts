import { sealWithAad, type KeyProvider } from "@vetoflux/crypto";
import type { EmailOutbox, OutboxEmail } from "../../application/ports/email-outbox.ts";
import type { IdGenerator } from "../../application/ports/id-generator.ts";
import type { UnitOfWorkScope } from "./unit-of-work-scope.ts";

/**
 * The associated data sealed with each payload (spec §4.5): the database, table and row ID,
 * plus the template and the recipient. A payload copied into another row, or a row whose
 * recipient was changed afterwards, then fails to decrypt, so a one-time link cannot be
 * redirected to someone else. The Day 3 sending worker opens it with the same function.
 */
export function outboxAssociatedData(row: {
  id: string;
  template: string;
  toEmail: string;
}): Uint8Array {
  const recipient = row.toEmail.toLowerCase(); // to_email is citext: compare case-insensitively
  return new TextEncoder().encode(`vf_control/email_outbox/${row.id}/${row.template}/${recipient}`);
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
    const sealed = sealWithAad(
      key,
      plaintext,
      outboxAssociatedData({ id, template: email.template, toEmail: email.toEmail.value }),
    );
    key.fill(0); // our own copy (KeyProvider hands out copies); wipe it once used
    plaintext.fill(0);

    // A plain INSERT with no RETURNING: s4_app may add account emails (workspace_id NULL) but
    // has no SELECT on this table, so it can never read a queued link back (spec Q14).
    await tx.$executeRaw`
      INSERT INTO email_outbox (id, workspace_id, to_email, template, payload_enc)
      VALUES (${id}::uuid, NULL, ${email.toEmail.value}, ${email.template}, ${sealed})`;
  }
}
