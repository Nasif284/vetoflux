import { IdentityErrors } from "../../../domain/errors/identity.errors.ts";
import * as client from "openid-client";
import type {
  GoogleCodeExchange,
  IGoogleIdentity,
  IGoogleProfile,
} from "../../../application/ports/services/google-identity.port.ts";

export const GOOGLE_TIMEOUT_SECONDS = 5;

const SCOPE = "openid email profile";
const ID_TOKEN_ALGORITHM = "RS256";
const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "localhost"]);
const UNAVAILABLE_CODES = new Set([
  "OAUTH_TIMEOUT",
  "OAUTH_ABORT",
  "OAUTH_RESPONSE_IS_NOT_CONFORM",
  "OAUTH_RESPONSE_IS_NOT_JSON",
]);
const FIRST_SERVER_ERROR_STATUS = 500;

export interface IGoogleIdentitySettings {
  issuer: URL;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export class OpenIdClientGoogleIdentity implements IGoogleIdentity {
  readonly #settings: IGoogleIdentitySettings;
  #configuration: Promise<client.Configuration> | undefined;

  constructor(settings: IGoogleIdentitySettings) {
    if (!isAllowedIssuer(settings.issuer)) {
      throw new Error("The Google issuer must use https.");
    }
    this.#settings = { ...settings, issuer: new URL(settings.issuer.href) };
  }

  async authorizationUrl(params: {
    state: string;
    nonce: string;
    codeChallenge: string;
  }): Promise<string> {
    const configuration = await this.#discover();
    return client
      .buildAuthorizationUrl(configuration, {
        redirect_uri: this.#settings.redirectUri,
        response_type: "code",
        scope: SCOPE,
        state: params.state,
        nonce: params.nonce,
        code_challenge: params.codeChallenge,
        code_challenge_method: "S256",
      })
      .toString();
  }

  async exchangeCode(params: {
    code: string;
    codeVerifier: string;
    nonce: string;
    iss?: string | null;
  }): Promise<GoogleCodeExchange> {
    const configuration = await this.#discover();
    const callbackUrl = new URL(this.#settings.redirectUri);
    callbackUrl.searchParams.set("code", params.code);
    if (params.iss !== undefined && params.iss !== null && params.iss !== "") {
      callbackUrl.searchParams.set("iss", params.iss);
    }

    let claims: client.IDToken | undefined;
    try {
      const tokens = await client.authorizationCodeGrant(configuration, callbackUrl, {
        pkceCodeVerifier: params.codeVerifier,
        expectedNonce: params.nonce,
        // eslint-disable-next-line @typescript-eslint/no-deprecated -- Security: the use case already compared `state` with the sealed cookie.
        expectedState: client.skipStateCheck,
        idTokenExpected: true,
      });
      claims = tokens.claims();
    } catch (error) {
      if (isUnavailable(error)) {
        throw IdentityErrors.googleUnavailable();
      }
      if (isOpenIdClientError(error)) {
        return { outcome: "rejected" };
      }
      throw error;
    }

    const profile = claims === undefined ? null : toProfile(claims);
    return profile === null ? { outcome: "rejected" } : { outcome: "verified", profile };
  }

  #discover(): Promise<client.Configuration> {
    this.#configuration ??= this.#runDiscovery().catch((error: unknown) => {
      this.#configuration = undefined;
      throw error;
    });
    return this.#configuration;
  }

  async #runDiscovery(): Promise<client.Configuration> {
    const { issuer, clientId, clientSecret } = this.#settings;
    let configuration: client.Configuration;
    try {
      configuration = await client.discovery(
        issuer,
        clientId,
        { id_token_signed_response_alg: ID_TOKEN_ALGORITHM },
        client.ClientSecretPost(clientSecret),
        {
          timeout: GOOGLE_TIMEOUT_SECONDS,
          execute: isLoopbackHttp(issuer)
            ? // eslint-disable-next-line @typescript-eslint/no-deprecated -- marked only to draw attention; limited to an issuer on this machine.
              [client.allowInsecureRequests]
            : [],
        },
      );
    } catch (error) {
      if (isOpenIdClientError(error) || error instanceof TypeError) {
        throw IdentityErrors.googleUnavailable();
      }
      throw error;
    }
    // Security: also verify the ID token against Google's JWKS; openid-client skips it by default.
    client.enableNonRepudiationChecks(configuration);
    return configuration;
  }
}

function isAllowedIssuer(issuer: URL): boolean {
  return issuer.protocol === "https:" || isLoopbackHttp(issuer);
}

function isLoopbackHttp(issuer: URL): boolean {
  return issuer.protocol === "http:" && LOOPBACK_HOSTNAMES.has(issuer.hostname);
}

function isOpenIdClientError(error: unknown): boolean {
  return (
    error instanceof client.ClientError ||
    error instanceof client.ResponseBodyError ||
    error instanceof client.AuthorizationResponseError ||
    error instanceof client.WWWAuthenticateChallengeError
  );
}

function isUnavailable(error: unknown): boolean {
  if (error instanceof TypeError) {
    return true;
  }
  if (error instanceof client.ResponseBodyError) {
    return error.status >= FIRST_SERVER_ERROR_STATUS;
  }
  return error instanceof client.ClientError && UNAVAILABLE_CODES.has(error.code ?? "");
}

function toProfile(claims: client.IDToken): IGoogleProfile | null {
  const { sub, email, email_verified: emailVerified, name } = claims;
  if (typeof email !== "string") {
    return null;
  }
  return {
    subject: sub,
    email,
    // Security: only a JSON `true` counts, so a string "true" or a missing claim is unverified.
    emailVerified: emailVerified === true,
    name: typeof name === "string" && name.length > 0 ? name : null,
  };
}
