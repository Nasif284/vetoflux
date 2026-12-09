export interface PkcePair {
  /** Kept secret in the sealed state cookie; sent to Google only in the code exchange. */
  verifier: string;
  /** BASE64URL(SHA-256(verifier)), sent in the authorization URL. */
  challenge: string;
}

export interface PkceGenerator {
  /** A new random verifier and its S256 challenge. */
  create(): PkcePair;
}
