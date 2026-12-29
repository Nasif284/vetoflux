import { describe, expect, it } from "vitest";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { EventStream } from "../value-objects/event-stream.value-object.ts";
import { OutboxEvent } from "./outbox-event.entity.ts";

const CREATED_AT = new Date("2026-12-29T10:00:00Z");
const ID = "0193a5e4-7b1c-7d2e-8f3a-000000000001";
const STREAM = EventStream.create(
  WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000001"),
  "vf.config-changes.v1",
);

function restore(payload: Uint8Array, createdAt: Date): OutboxEvent {
  return OutboxEvent.restore({
    id: ID,
    stream: STREAM,
    eventType: "key.revoked",
    schemaVersion: 1,
    payload,
    createdAt,
    attempts: 3,
  });
}

describe("OutboxEvent", () => {
  it("returns what it was restored with", () => {
    const event = restore(new Uint8Array([1, 2, 3]), CREATED_AT);

    expect(event.id).toBe(ID);
    expect(event.stream.equals(STREAM)).toBe(true);
    expect(event.eventType).toBe("key.revoked");
    expect(event.schemaVersion).toBe(1);
    expect([...event.payload]).toEqual([1, 2, 3]);
    expect(event.createdAt).toEqual(CREATED_AT);
    expect(event.attempts).toBe(3);
  });

  it("cannot be changed through the values it was restored with", () => {
    const payload = new Uint8Array([1, 2, 3]);
    const createdAt = new Date(CREATED_AT.getTime());
    const event = restore(payload, createdAt);

    payload[0] = 9;
    createdAt.setTime(0);

    expect([...event.payload]).toEqual([1, 2, 3]);
    expect(event.createdAt).toEqual(CREATED_AT);
  });

  it("cannot be changed through the values it returns", () => {
    const event = restore(new Uint8Array([1, 2, 3]), CREATED_AT);

    event.payload[0] = 9;
    event.createdAt.setTime(0);

    expect([...event.payload]).toEqual([1, 2, 3]);
    expect(event.createdAt).toEqual(CREATED_AT);
  });
});
