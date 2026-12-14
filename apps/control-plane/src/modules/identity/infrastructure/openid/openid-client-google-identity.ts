import { DomainError } from "@vetoflux/errors";
import * as client from "openid-client";
import type {
  GoogleCodeExchange,
  GoogleIdentity,
  GoogleProfile,
} from "../../application/ports/services/google-identity.port.ts";

/** Every call to Google (discovery, JWKS, token exchange) gives up after this (spec §12 Q8). */
export const GOOGLE_TIMEOUT_SECONDS = 5;

const SCOPE = "openid email profile";
// Google signs ID tokens with RS256. Pinning it refuses every other `alg`, including "none".
const ID_TOKEN_ALGORITHM = "RS256";
// Plain http is allowed only for an issuer on this machine (the test fake issuer).
const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "localhost"]);
// openid-client codes that mean "Google did not answer properly", not "Google said no".
const UNAVAILABLE_CODES = new Set([
  "OAUTH_TIMEOUT",
  "OAUTH_ABORT",
  "OAUTH_RESPONSE_IS_NOT_CONFORM",
  "OAUTH_RESPONSE_IS_NOT_JSON",
]);
const FIRST_SERVER_ERROR_STATUS = 500;

export interface GoogleIdentitySettings {
  /** `https://accounts.google.com` in production. */
  issuer: URL;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

/** Google sign-in (OpenID Connect, authorization code with PKCE) through `openid-client`. */
export class OpenIdClientGoogleIdentity implements GoogleIdentity {
  readonly #settings: GoogleIdentitySettings;
  // The discovery in progress or done. Cleared on failure, so the next call tries again.
  #configuration: Promise<client.Configuration> | undefined;

  constructor(settings: GoogleIdentitySettings) {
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
    // openid-client reads the code from the callback URL and sends the URL without its query as
    // `redirect_uri`, so we rebuild the callback URL from our own setting.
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
        // Security: the use case already compared `state` with the sealed cookie before this call.
        // eslint-disable-next-line @typescript-eslint/no-deprecated -- marked only to draw attention; the check is done by the caller.
        expectedState: client.skipStateCheck,
        idTokenExpected: true,
      });
      claims = tokens.claims();
    } catch (error) {
      if (isUnavailable(error)) {
        throw unavailable();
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
          // Also becomes the timeout of every later call made with this configuration.
          timeout: GOOGLE_TIMEOUT_SECONDS,
          execute: isLoopbackHttp(issuer)
            ? // eslint-disable-next-line @typescript-eslint/no-deprecated -- marked only to draw attention; limited to an issuer on this machine.
              [client.allowInsecureRequests]
            : [],
        },
      );
    } catch (error) {
      // Any discovery failure (unreachable, bad metadata) means Google cannot be used right now.
      if (isOpenIdClientError(error) || error instanceof TypeError) {
        throw unavailable();
      }
      throw error;
    }
    // Security: by default openid-client trusts the TLS connection for an ID token from the
    // token endpoint and skips its signature (OIDC Core §3.1.3.7). We check it against Google's
    // JWKS as well, so a token that was not signed by the issuer is always rejected.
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

/** A network failure, a timeout, a 5xx or a malformed answer: Google is down, not saying no. */
function isUnavailable(error: unknown): boolean {
  // fetch reports a refused or dropped connection as a TypeError.
  if (error instanceof TypeError) {
    return true;
  }
  if (error instanceof client.ResponseBodyError) {
    return error.status >= FIRST_SERVER_ERROR_STATUS;
  }
  return error instanceof client.ClientError && UNAVAILABLE_CODES.has(error.code ?? "");
}

// Security: no `cause`. openid-client's errors can carry the response body, the ID token or
// its claims, and those must never reach a log.
function unavailable(): DomainError {
  return new DomainError("VF_DEPENDENCY_UNAVAILABLE", "Google sign-in is unavailable.");
}

/** Null when the ID token lacks an email: Google always sends one for the `email` scope. */
function toProfile(claims: client.IDToken): GoogleProfile | null {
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
