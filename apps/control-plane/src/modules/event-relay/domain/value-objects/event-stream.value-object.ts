import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";

/** The events of one workspace on one topic: they are sent in order, one relay at a time. */
export class EventStream {
  readonly workspaceId: WorkspaceId;
  readonly topic: string;

  private constructor(workspaceId: WorkspaceId, topic: string) {
    this.workspaceId = workspaceId;
    this.topic = topic;
  }

  static create(workspaceId: WorkspaceId, topic: string): EventStream {
    return new EventStream(workspaceId, topic);
  }

  get key(): string {
    return `${this.topic}:${this.workspaceId.value}`;
  }

  equals(other: EventStream): boolean {
    return this.key === other.key;
  }
}
