/** Wraps and unwraps data keys, bound to a context; the seam a KMS implementation plugs into. */
export interface KeyEncryptionKey {
  readonly id: string;
  wrap(dataKey: Uint8Array, context: string): Promise<Uint8Array>;
  /** Returns null when the blob, the context or the key does not match. */
  unwrap(wrapped: Uint8Array, context: string): Promise<Uint8Array | null>;
}
