import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Always a plain UUID, so it is safe to place inside a Redis key. */
export class WorkspaceId {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): WorkspaceId {
    if (!UUID_PATTERN.test(raw)) {
      throw EdgeGatewayErrors.configInvalid("workspace id is not a UUID");
    }
    return new WorkspaceId(raw.toLowerCase());
  }

  equals(other: WorkspaceId): boolean {
    return this.value === other.value;
  }
}
