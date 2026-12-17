export interface GoogleProfile {
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
}

export type GoogleCodeExchange =
  { outcome: "verified"; profile: GoogleProfile } | { outcome: "rejected" };

export interface GoogleIdentity {
  authorizationUrl(params: {
    state: string;
    nonce: string;
    codeChallenge: string;
  }): Promise<string>;

  exchangeCode(params: {
    code: string;
    codeVerifier: string;
    nonce: string;
    iss?: string | null;
  }): Promise<GoogleCodeExchange>;
}
