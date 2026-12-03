/** New row IDs. The adapter returns UUIDv7 strings (spec Q19); IDs are made in code, not by the database. */
export interface IdGenerator {
  next(): string;
}
