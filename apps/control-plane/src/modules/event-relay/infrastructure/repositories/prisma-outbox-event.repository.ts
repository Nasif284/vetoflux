import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IOutboxBacklog,
  IOutboxEventRepository,
} from "../../application/ports/repositories/outbox-event.repository.port.ts";
import type { OutboxEvent } from "../../domain/entities/outbox-event.entity.ts";
import type { RelayFailureReason } from "../../domain/enums/relay-failure-reason.enum.ts";
import { EventRelayErrors } from "../../domain/errors/event-relay.errors.ts";
import { EventStream } from "../../domain/value-objects/event-stream.value-object.ts";
import {
  toOutboxEvent,
  type IOutboxEventRow,
} from "./mappers/outbox-event.mapper.ts";

const MAX_CANDIDATES = 20;

export class PrismaOutboxEventRepository implements IOutboxEventRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async claimNextStream({
    skip,
  }: {
    skip: readonly EventStream[];
  }): Promise<EventStream | null> {
    const skippedWorkspaces = skip.map((stream) => stream.workspaceId.value);
    const skippedTopics = skip.map((stream) => stream.topic);
    const candidates = await this.#tx.$queryRaw<
      { workspaceId: string; topic: string }[]
    >`
      SELECT e.workspace_id::text AS "workspaceId", e.topic
      FROM outbox_events AS e
      WHERE e.published_at IS NULL
        AND NOT EXISTS (
          SELECT 1
          FROM unnest(${skippedWorkspaces}::uuid[], ${skippedTopics}::text[])
            AS s(workspace_id, topic)
          WHERE s.workspace_id = e.workspace_id AND s.topic = e.topic)
      GROUP BY e.workspace_id, e.topic
      ORDER BY min(e.seq)
      LIMIT ${MAX_CANDIDATES}::int`;
    for (const { workspaceId, topic } of candidates) {
      const stream = EventStream.create(WorkspaceId.create(workspaceId), topic);
      if (await this.#tryLock(stream)) {
        return stream;
      }
    }
    return null;
  }

  async loadUnsent(stream: EventStream, limit: number): Promise<OutboxEvent[]> {
    const rows = await this.#tx.$queryRaw<IOutboxEventRow[]>`
      SELECT id::text AS "id", event_type AS "eventType", schema_version AS "schemaVersion",
             payload, created_at AS "createdAt", attempts
      FROM outbox_events
      WHERE workspace_id = ${stream.workspaceId.value}::uuid AND topic = ${stream.topic}
        AND published_at IS NULL
      ORDER BY seq
      LIMIT ${limit}::int`;
    return rows.map((row) => toOutboxEvent(row, stream));
  }

  // The database's clock, because the clean-up rule compares this time with the database's now().
  async markPublished(eventIds: readonly string[]): Promise<void> {
    const count = await this.#tx.$executeRaw`
      UPDATE outbox_events SET published_at = clock_timestamp()
      WHERE id = ANY (${[...eventIds]}::uuid[]) AND published_at IS NULL`;
    if (count !== eventIds.length) {
      throw EventRelayErrors.eventNotPending();
    }
  }

  async recordFailure(
    eventId: string,
    reason: RelayFailureReason,
  ): Promise<void> {
    const count = await this.#tx.$executeRaw`
      UPDATE outbox_events SET attempts = attempts + 1, last_error = ${reason}
      WHERE id = ${eventId}::uuid AND published_at IS NULL`;
    if (count !== 1) {
      throw EventRelayErrors.eventNotPending();
    }
  }

  async backlog(): Promise<IOutboxBacklog> {
    const rows = await this.#tx.$queryRaw<
      { pending: bigint; oldest: Date | null }[]
    >`
      SELECT count(*) AS "pending", min(created_at) AS "oldest"
      FROM outbox_events WHERE published_at IS NULL`;
    return {
      pending: Number(rows[0]?.pending ?? 0n),
      oldestCreatedAt: rows[0]?.oldest ?? null,
    };
  }

  async #tryLock({ workspaceId, topic }: EventStream): Promise<boolean> {
    const rows = await this.#tx.$queryRaw<{ locked: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(
        hashtextextended('outbox-relay:' || ${topic}::text || ':' || ${workspaceId.value}::text, 0))
        AS "locked"`;
    return rows[0]?.locked === true;
  }
}
