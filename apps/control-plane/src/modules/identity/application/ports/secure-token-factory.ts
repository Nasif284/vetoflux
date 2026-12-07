/** A fresh random token and the SHA-256 that is stored in its place. */
export interface SecureToken {
  /** Goes to the user (cookie or emailed link) and is never stored. */
  readonly token: string;
  /** 32 bytes. Only this is stored, so a database leak gives no usable token. */
  readonly hash: Uint8Array;
}

/** Random tokens for refresh cookies and emailed links. The adapter wraps `@vetoflux/crypto`. */
export interface SecureTokenFactory {
  create(): SecureToken;

  /** Hashes a token the user sent back, to look it up by its stored hash. */
  hash(token: string): Uint8Array;
}
