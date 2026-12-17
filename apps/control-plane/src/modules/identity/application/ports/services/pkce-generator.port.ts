export interface PkcePair {
  verifier: string;
  challenge: string;
}

export interface PkceGenerator {
  create(): PkcePair;
}
