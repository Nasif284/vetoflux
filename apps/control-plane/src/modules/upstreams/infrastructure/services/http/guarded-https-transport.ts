import type { ClientRequest, IncomingHttpHeaders, IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import type { IMcpTarget } from "../../../application/ports/services/upstream-mcp-client.port.ts";
import { AuthTypes } from "../../../domain/enums/auth-type.enum.ts";
import {
  UpstreamSyncFailures,
  type UpstreamSyncFailure,
} from "../../../domain/enums/upstream-sync-failure.enum.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import type { AuthHeaderName } from "../../../domain/value-objects/auth-header-name.value-object.ts";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import { createPinnedLookup, type AddressPolicy, type ResolveHost } from "./pinned-lookup.ts";
import { UpstreamRequestError } from "./upstream-request-error.ts";

const DEFAULT_HTTPS_PORT = 443;

// Security: identity, because a small compressed body can unpack to a huge one.
const FIXED_HEADERS = {
  "user-agent": "vetoflux-sync/1",
  "accept-encoding": "identity",
};

export interface ITransportLimits {
  /** DNS, TCP and TLS together, for each request. */
  connectMs: number;
  /** From `open` to the last byte of the last response. */
  operationMs: number;
  /** All response bodies of one operation together. */
  maxResponseBytes: number;
}

export interface IGuardedHttpsTransportDeps {
  resolveHost: ResolveHost;
  isAllowedAddress: AddressPolicy;
  limits: ITransportLimits;
}

export interface IGuardedRequest {
  method: "GET" | "POST" | "DELETE";
  url: URL;
  headers?: Readonly<Record<string, string>>;
  body?: string;
}

export interface IGuardedResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: AsyncIterable<Uint8Array>;
}

/** The requests of one test or sync; they share one deadline and one byte budget. */
export interface IGuardedOperation {
  /** Throws `UpstreamRequestError`, as does reading the body. */
  request(request: IGuardedRequest): Promise<IGuardedResponse>;
  /** Stops every open request and drops the credential. */
  close(): void;
}

export class GuardedHttpsTransport {
  readonly #lookup: LookupFunction;
  readonly #isAllowedAddress: AddressPolicy;
  readonly #limits: ITransportLimits;

  constructor(deps: IGuardedHttpsTransportDeps) {
    this.#lookup = createPinnedLookup(deps.resolveHost, deps.isAllowedAddress);
    this.#isAllowedAddress = deps.isAllowedAddress;
    this.#limits = deps.limits;
  }

  open(
    target: Pick<IMcpTarget, "baseUrl" | "authHeaderName">,
    credential: UpstreamCredential | null,
  ): IGuardedOperation {
    return new HttpsOperation({
      origin: target.baseUrl.origin(),
      credentialHeaders: credentialHeaders(credential, target.authHeaderName),
      lookup: this.#lookup,
      isAllowedAddress: this.#isAllowedAddress,
      limits: this.#limits,
    });
  }
}

interface IHttpsOperationDeps {
  origin: string;
  credentialHeaders: Readonly<Record<string, string>>;
  lookup: LookupFunction;
  isAllowedAddress: AddressPolicy;
  limits: ITransportLimits;
}

class HttpsOperation implements IGuardedOperation {
  readonly #origin: string;
  readonly #lookup: LookupFunction;
  readonly #isAllowedAddress: AddressPolicy;
  readonly #limits: ITransportLimits;
  readonly #openRequests = new Set<ClientRequest>();
  readonly #deadline: NodeJS.Timeout;
  #credentialHeaders: Readonly<Record<string, string>>;
  #receivedBytes = 0;
  #stopReason: UpstreamRequestError | null = null;

  constructor(deps: IHttpsOperationDeps) {
    this.#origin = deps.origin;
    this.#credentialHeaders = deps.credentialHeaders;
    this.#lookup = deps.lookup;
    this.#isAllowedAddress = deps.isAllowedAddress;
    this.#limits = deps.limits;
    this.#deadline = setTimeout(() => {
      this.#stop(UpstreamSyncFailures.TIMEOUT);
    }, deps.limits.operationMs);
  }

  async request(request: IGuardedRequest): Promise<IGuardedResponse> {
    this.#checkMayConnect(request.url);
    const response = await this.#send(request);
    try {
      this.#checkResponse(response);
    } catch (error) {
      response.destroy();
      throw error;
    }
    return {
      status: response.statusCode ?? 0,
      headers: response.headers,
      body: this.#readBody(response),
    };
  }

  close(): void {
    this.#stop(UpstreamSyncFailures.UNREACHABLE);
  }

  #stop(failure: UpstreamSyncFailure): void {
    this.#stopReason ??= new UpstreamRequestError(failure);
    clearTimeout(this.#deadline);
    this.#credentialHeaders = {};
    for (const openRequest of this.#openRequests) {
      openRequest.destroy(this.#stopReason);
    }
  }

  #checkMayConnect(url: URL): void {
    if (this.#stopReason !== null) {
      throw this.#stopReason;
    }
    // Security: an upstream can name the next URL; the credential never leaves its own origin.
    if (!isHttpsOn(url, this.#origin)) {
      throw new UpstreamRequestError(UpstreamSyncFailures.INVALID_RESPONSE);
    }
    // Security: Node calls no lookup for an IP address, so it is checked here.
    const host = hostOf(url);
    if (isIP(host) !== 0 && !this.#isAllowedAddress(host)) {
      throw new UpstreamRequestError(UpstreamSyncFailures.BLOCKED_ADDRESS);
    }
  }

  #send({ method, url, headers, body }: IGuardedRequest): Promise<IncomingMessage> {
    return new Promise((resolve, reject) => {
      let phaseFailure: UpstreamSyncFailure = UpstreamSyncFailures.UNREACHABLE;
      const outgoing = httpsRequest({
        host: hostOf(url),
        port: url.port === "" ? DEFAULT_HTTPS_PORT : Number(url.port),
        path: url.pathname + url.search,
        method,
        // Security: the last name wins, so a caller cannot replace a fixed or credential header.
        headers: { ...headers, ...FIXED_HEADERS, ...this.#credentialHeaders },
        lookup: this.#lookup,
        // Security: a new agent per request, so no proxy from the environment and no reused socket.
        agent: false,
        // Security: set here, because an environment variable can turn the default off.
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
      });
      this.#openRequests.add(outgoing);
      const connectTimer = setTimeout(() => {
        outgoing.destroy(new UpstreamRequestError(UpstreamSyncFailures.TIMEOUT));
      }, this.#limits.connectMs);
      outgoing.once("socket", (socket) => {
        socket.once("connect", () => {
          phaseFailure = UpstreamSyncFailures.TLS_FAILED;
        });
        socket.once("secureConnect", () => {
          phaseFailure = UpstreamSyncFailures.UNREACHABLE;
          clearTimeout(connectTimer);
        });
      });
      outgoing.on("error", (error) => {
        reject(this.#asRequestError(error, phaseFailure));
      });
      outgoing.once("close", () => {
        clearTimeout(connectTimer);
        this.#openRequests.delete(outgoing);
        // Security: Node closes a 101 answer without an error, so only this ends the wait.
        reject(this.#asRequestError(null, UpstreamSyncFailures.INVALID_RESPONSE));
      });
      outgoing.once("response", (response) => {
        // Without a listener, a connection lost before the body is read could crash the process.
        response.on("error", () => undefined);
        resolve(response);
      });
      outgoing.end(body);
    });
  }

  #checkResponse(response: IncomingMessage): void {
    const status = response.statusCode ?? 0;
    // Security: a redirect could point at an internal host.
    if (status >= 300 && status < 400) {
      throw new UpstreamRequestError(UpstreamSyncFailures.REDIRECT_REFUSED);
    }
    const encoding = response.headers["content-encoding"]?.trim().toLowerCase() ?? "identity";
    if (encoding !== "identity") {
      throw new UpstreamRequestError(UpstreamSyncFailures.INVALID_RESPONSE);
    }
    const declaredBytes = Number(response.headers["content-length"] ?? 0);
    if (this.#receivedBytes + declaredBytes > this.#limits.maxResponseBytes) {
      throw new UpstreamRequestError(UpstreamSyncFailures.TOO_LARGE);
    }
  }

  async *#readBody(response: IncomingMessage): AsyncGenerator<Uint8Array, void, undefined> {
    try {
      for await (const chunk of response as AsyncIterable<Buffer>) {
        this.#receivedBytes += chunk.length;
        if (this.#receivedBytes > this.#limits.maxResponseBytes) {
          throw new UpstreamRequestError(UpstreamSyncFailures.TOO_LARGE);
        }
        yield chunk;
      }
      // Security: a stream we cut at the deadline can look complete, so it is checked here.
      if (this.#stopReason !== null) {
        throw this.#stopReason;
      }
    } catch (error) {
      throw this.#asRequestError(error, UpstreamSyncFailures.UNREACHABLE);
    }
  }

  #asRequestError(error: unknown, otherwise: UpstreamSyncFailure): UpstreamRequestError {
    if (this.#stopReason !== null) {
      return this.#stopReason;
    }
    if (error instanceof UpstreamRequestError) {
      return error;
    }
    return new UpstreamRequestError(
      isHttpParseError(error) ? UpstreamSyncFailures.INVALID_RESPONSE : otherwise,
    );
  }
}

/** Also checks the scheme, because `blob:https://host/x` has the origin of `https://host`. */
export function isHttpsOn(url: URL, origin: string): boolean {
  return url.protocol === "https:" && url.origin === origin;
}

function hostOf(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, "");
}

function isHttpParseError(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    error.code.startsWith("HPE_")
  );
}

function credentialHeaders(
  credential: UpstreamCredential | null,
  authHeaderName: AuthHeaderName | null,
): Record<string, string> {
  if (credential === null) {
    return {};
  }
  const { authType, secret, username, password } = credential;
  if (authType === AuthTypes.BEARER && secret !== null) {
    return { authorization: `Bearer ${secret.reveal()}` };
  }
  if (authType === AuthTypes.CUSTOM_HEADER && secret !== null && authHeaderName !== null) {
    return { [authHeaderName.value]: secret.reveal() };
  }
  if (authType === AuthTypes.BASIC && username !== null && password !== null) {
    const pair = `${username.reveal()}:${password.reveal()}`;
    return {
      authorization: `Basic ${Buffer.from(pair, "utf8").toString("base64")}`,
    };
  }
  // Security: fail closed, a call never goes out without the credential it should carry.
  throw UpstreamsErrors.credentialUnavailable();
}
