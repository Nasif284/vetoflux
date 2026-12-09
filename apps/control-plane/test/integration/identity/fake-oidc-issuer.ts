import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, type CryptoKey, type JWK, SignJWT, UnsecuredJWT } from "jose";

export const FAKE_KEY_ID = "fake-issuer-key-1";
export const DEFAULT_NONCE = "nonce-from-the-sign-in-start";
export const DEFAULT_SUBJECT = "google-subject-123";
export const DEFAULT_EMAIL = "alice@example.com";

type Claims = Record<string, unknown>;

/** What the next token endpoint answer should look like. Every field is optional. */
export interface NextTokenResponse {
  /** Merged over the default claims; a value of `undefined` removes that claim. */
  claims?: Claims;
  /** Signs with this key instead of the issuer's own key (same `kid`, so only the signature is wrong). */
  signingKey?: CryptoKey;
  /** Sends an unsigned ID token (`alg: none`). */
  unsigned?: boolean;
  /** Leaves `id_token` out of the response. */
  omitIdToken?: boolean;
  /** Replaces the whole answer: HTTP status and raw body. */
  status?: number;
  body?: string;
  /** Waits this long before answering. */
  delayMs?: number;
}

export interface RecordedRequest {
  path: string;
  authorization: string | undefined;
  /** The parsed `application/x-www-form-urlencoded` body (token endpoint only). */
  form: Record<string, string>;
}

/**
 * A small OpenID Connect provider on 127.0.0.1 that stands in for Google. It serves discovery,
 * the key set and a token endpoint, and signs ID tokens with a key pair made for the test run.
 */
export class FakeOidcIssuer {
  readonly #server: Server;
  readonly #origin: string;
  readonly #clientId: string;
  readonly #privateKey: CryptoKey;
  readonly #publicJwk: JWK;
  readonly #timers = new Set<NodeJS.Timeout>();
  #nextToken: NextTokenResponse = {};
  #failNextDiscovery = false;
  #jwksDown = false;
  #discoveryHits = 0;
  #lastIdToken: string | undefined;
  readonly #tokenRequests: RecordedRequest[] = [];

  private constructor(
    server: Server,
    origin: string,
    clientId: string,
    privateKey: CryptoKey,
    publicJwk: JWK,
  ) {
    this.#server = server;
    this.#origin = origin;
    this.#clientId = clientId;
    this.#privateKey = privateKey;
    this.#publicJwk = publicJwk;
  }

  static async start(options: { clientId: string }): Promise<FakeOidcIssuer> {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const publicJwk = {
      ...(await exportJWK(publicKey)),
      kid: FAKE_KEY_ID,
      alg: "RS256",
      use: "sig",
    };

    // The handler needs the issuer, and the issuer needs the port, so the handler is wired after listen.
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const issuer = new FakeOidcIssuer(
      server,
      `http://127.0.0.1:${String(port)}`,
      options.clientId,
      privateKey,
      publicJwk,
    );
    server.on("request", (req, res) => {
      void issuer.#handle(req, res);
    });
    return issuer;
  }

  /** A URL on 127.0.0.1 where nothing listens: the port was free a moment ago. */
  static async closedPortUrl(): Promise<URL> {
    const issuer = await FakeOidcIssuer.start({ clientId: "unused" });
    const url = issuer.url;
    await issuer.close();
    return url;
  }

  get url(): URL {
    return new URL(this.#origin);
  }

  get discoveryHits(): number {
    return this.#discoveryHits;
  }

  get tokenRequests(): readonly RecordedRequest[] {
    return this.#tokenRequests;
  }

  /** The ID token most recently put into a token response. */
  get lastIdToken(): string | undefined {
    return this.#lastIdToken;
  }

  get authorizationEndpoint(): string {
    return `${this.#origin}/authorize`;
  }

  /** The knobs apply to the next token request only, then reset. */
  setNextToken(next: NextTokenResponse): void {
    this.#nextToken = next;
  }

  failNextDiscovery(): void {
    this.#failNextDiscovery = true;
  }

  setJwksDown(down: boolean): void {
    this.#jwksDown = down;
  }

  async close(): Promise<void> {
    for (const timer of this.#timers) clearTimeout(timer);
    // A delayed request would otherwise keep the server open until it answers.
    this.#server.closeAllConnections();
    await new Promise<void>((resolve) => {
      this.#server.close(() => {
        resolve();
      });
    });
  }

  async #handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = new URL(req.url ?? "/", this.#origin).pathname;

    if (path === "/.well-known/openid-configuration") {
      this.#discoveryHits += 1;
      if (this.#failNextDiscovery) {
        this.#failNextDiscovery = false;
        sendJson(res, 500, { error: "server_error" });
        return;
      }
      sendJson(res, 200, {
        issuer: this.#origin,
        authorization_endpoint: this.authorizationEndpoint,
        token_endpoint: `${this.#origin}/token`,
        jwks_uri: `${this.#origin}/jwks`,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
      });
      return;
    }

    if (path === "/jwks") {
      if (this.#jwksDown) {
        sendJson(res, 500, { error: "server_error" });
        return;
      }
      sendJson(res, 200, { keys: [this.#publicJwk] });
      return;
    }

    if (path === "/token" && req.method === "POST") {
      const form = Object.fromEntries(new URLSearchParams(await readBody(req)));
      this.#tokenRequests.push({ path, authorization: req.headers.authorization, form });
      const next = this.#nextToken;
      this.#nextToken = {};
      if (next.delayMs !== undefined) await this.#wait(next.delayMs);
      await this.#answerToken(res, next);
      return;
    }

    sendJson(res, 404, { error: "not_found" });
    return;
  }

  async #answerToken(res: ServerResponse, next: NextTokenResponse): Promise<void> {
    if (next.status !== undefined) {
      res.writeHead(next.status, { "content-type": "application/json" });
      res.end(next.body ?? "{}");
      return;
    }
    const body: Record<string, string> = {
      access_token: "google-access-token",
      token_type: "Bearer",
    };
    if (next.omitIdToken !== true) {
      this.#lastIdToken = await this.#signIdToken(next);
      body["id_token"] = this.#lastIdToken;
    }
    sendJson(res, 200, body);
  }

  async #signIdToken(next: NextTokenResponse): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const claims: Claims = {
      iss: this.#origin,
      aud: this.#clientId,
      sub: DEFAULT_SUBJECT,
      email: DEFAULT_EMAIL,
      email_verified: true,
      name: "Alice Example",
      nonce: DEFAULT_NONCE,
      iat: now,
      exp: now + 300,
      ...next.claims,
    };
    if (next.unsigned === true) {
      return new UnsecuredJWT(claims).encode();
    }
    return new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid: FAKE_KEY_ID })
      .sign(next.signingKey ?? this.#privateKey);
  }

  #wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.#timers.delete(timer);
        resolve();
      }, ms);
      this.#timers.add(timer);
    });
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}
