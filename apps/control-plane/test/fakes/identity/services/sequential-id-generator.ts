import type { IdGenerator } from "../../../../src/modules/identity/application/ports/services/id-generator.port.ts";

// UUIDv7-shaped ids that count up: 0193a5e0-0000-7000-8000-000000000001, …02, …
export class SequentialIdGenerator implements IdGenerator {
  readonly issued: string[] = [];

  newId(): string {
    const id = `0193a5e0-0000-7000-8000-${(this.issued.length + 1).toString(16).padStart(12, "0")}`;
    this.issued.push(id);
    return id;
  }
}
