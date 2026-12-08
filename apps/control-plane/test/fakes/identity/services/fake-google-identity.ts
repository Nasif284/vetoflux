import type { GoogleIdentity } from "../../../../src/modules/identity/application/ports/services/google-identity.port.ts";

type AuthorizationRequest = Parameters<GoogleIdentity["authorizationUrl"]>[0];

// Records every authorization request and returns a URL built from its parameters.
export class FakeGoogleIdentity implements GoogleIdentity {
  readonly authorizationRequests: AuthorizationRequest[] = [];

  authorizationUrl(params: AuthorizationRequest): Promise<string> {
    this.authorizationRequests.push({ ...params });
    const query = new URLSearchParams({
      state: params.state,
      nonce: params.nonce,
      code_challenge: params.codeChallenge,
    });
    return Promise.resolve(`https://accounts.google.test/auth?${query.toString()}`);
  }
}
