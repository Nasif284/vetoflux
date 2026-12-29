export interface IPkcePair {
  verifier: string;
  challenge: string;
}

export interface IPkceGenerator {
  create(): IPkcePair;
}
