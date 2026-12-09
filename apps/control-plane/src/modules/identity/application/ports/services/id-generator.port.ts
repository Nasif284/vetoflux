export interface IdGenerator {
  /** A new UUIDv7 string. */
  newId(): string;
}
