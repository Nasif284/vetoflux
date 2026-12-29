export interface IGoogleProfile {
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
}

export type GoogleCodeExchange =
  { outcome: "verified"; profile: IGoogleProfile } | { outcome: "rejected" };

export interface IGoogleIdentity {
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
