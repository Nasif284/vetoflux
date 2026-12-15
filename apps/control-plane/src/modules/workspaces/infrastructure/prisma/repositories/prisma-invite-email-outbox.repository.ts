import { sealEmailPayload } from "../../../../../shared/infrastructure/email/email-payload-codec.ts";
import type { TransactionClient } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  InviteEmail,
  InviteEmailOutboxRepository,
} from "../../../application/ports/repositories/invite-email-outbox.repository.port.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { EmailTemplates } from "../../../../../shared/domain/enums/email-template.enum.ts";
import { OutboundEmailStatuses } from "../../../../../shared/domain/enums/outbound-email-status.enum.ts";

const PAYLOAD_KEY_BYTES = 32;

export interface InviteEmailOutboxSettings {
  /** AES-256-GCM key for `payload_enc`, the same key as identity's account emails. */
  payloadKey: Uint8Array;
  /** Makes the row id (UUIDv7). */
  newId: () => string;
}

/** Queues invite emails in the caller's transaction; payloads are stored only encrypted. */
export class PrismaInviteEmailOutboxRepository implements InviteEmailOutboxRepository {
  readonly #tx: TransactionClient;
  readonly #payloadKey: Uint8Array;
  readonly #newId: () => string;

  constructor(tx: TransactionClient, settings: InviteEmailOutboxSettings) {
    if (settings.payloadKey.length !== PAYLOAD_KEY_BYTES) {
      throw new Error(`Email payload key must be ${String(PAYLOAD_KEY_BYTES)} bytes.`);
    }
    this.#tx = tx;
    this.#payloadKey = settings.payloadKey;
    this.#newId = settings.newId;
  }

  async enqueueInviteEmail(email: InviteEmail): Promise<void> {
    const id = this.#newId();
    // The keys of spec §3.7; link_expires_at lets the worker refuse to send a dead link (Q20).
    const payloadEnc = sealEmailPayload(
      this.#payloadKey,
      { rowId: id, template: EmailTemplates.INVITE },
      {
        invite_url: email.inviteUrl,
        workspace_name: email.workspaceName,
        inviter_name: email.inviterName,
        role: email.role,
        link_expires_at: email.expiresAt.toISOString(),
      },
    );

    // createMany, not create: create reads the row back, and s4_app has no SELECT on the outbox.
    await this.#tx.emailOutbox.createMany({
      data: [
        {
          id,
          workspaceId: email.workspaceId.value,
          toEmail: email.toEmail.value,
          template: EmailTemplates.INVITE,
          payloadEnc,
          status: OutboundEmailStatuses.QUEUED,
        },
      ],
    });
  }

  async countQueuedSince(workspaceId: WorkspaceId, since: Date): Promise<number> {
    // Security: a definer function (s4_app cannot read the outbox) that raises outside the context.
    const rows = await this.#tx.$queryRaw<{ count: number }[]>`
      SELECT workspaces_invite_emails_since(${workspaceId.value}::uuid, ${since}::timestamptz)
        AS count`;
    const count = rows[0]?.count;
    if (typeof count !== "number") {
      throw new Error("Invite email count is missing.");
    }
    return count;
  }
}
