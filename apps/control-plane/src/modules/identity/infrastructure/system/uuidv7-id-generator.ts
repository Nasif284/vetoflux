import { v7 as uuidv7 } from "uuid";
import type { IdGenerator } from "../../application/ports/id-generator.ts";

/**
 * Row IDs as UUIDv7 (spec Q19, db conventions): they start with a timestamp, so new rows land
 * at the end of each index instead of at random places.
 */
export class UuidV7IdGenerator implements IdGenerator {
  next(): string {
    return uuidv7();
  }
}
