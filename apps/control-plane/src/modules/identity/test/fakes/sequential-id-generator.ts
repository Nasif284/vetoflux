import type { IdGenerator } from "../../application/ports/id-generator.ts";

/** IDs in UUIDv7 shape that count up: 00000000-0000-7000-8000-000000000001, …0002, and so on. */
export class SequentialIdGenerator implements IdGenerator {
  #count = 0;

  next(): string {
    this.#count += 1;
    return `00000000-0000-7000-8000-${this.#count.toString(16).padStart(12, "0")}`;
  }
}
