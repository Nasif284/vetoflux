import type { ClientRequest, IncomingHttpHeaders, IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { pipeline, Transform } from "node:stream";
import { TransportFailures, type TransportFailure } from "./transport-failure.ts";
import { createPinnedLookup, type AddressPolicy, type ResolveHost } from "./pinned-lookup.ts";
import { UpstreamRequestError } from "./upstream-request-error.ts";

const DEFAULT_HTTPS_PORT = 443;

// Security: Node does much work for each chunk, also for a chunk of one byte.
const FREE_PIECES = 10_000;
const BYTES_PER_MORE_PIECE = 256;
const MAX_INFORMATIONAL_ANSWERS = 10;

// Security: identity, because a small compressed body can unpack to a huge one.
const ACCEPTED_ENCODING = { "accept-encoding": "identity" };

export interface ITransportLimits {
  /** DNS, TCP and TLS together, for each request. */
  connectMs: number;
  /** From `open` to the last byte of the last response. */
  operationMs: number;
  /** All response bodies of one operation together. */
  maxResponseBytes: number;
  /** The longest wait for the next byte once connected; no limit of its own when left out. */
  silenceMs?: number;
}

export interface IGuardedHttpsTransportDeps {
  resolveHost: ResolveHost;
  isAllowedAddress: AddressPolicy;
  limits: ITransportLimits;
  userAgent: string;
}

export interface IGuardedTarget {
  /** The only origin the credential may go to. */
  origin: string;
  /** Sent with every request, and dropped when the operation closes. */
  credentialHeaders: Readonly<Record<string, string>>;
  /** Aborting it stops the operation. */
  signal?: AbortSignal;
}

export interface IGuardedRequest {
  method: "GET" | "POST" | "DELETE";
  url: URL;
  headers?: Readonly<Record<string, string>>;
  body?: string;
  /** Closes the connection once the headers are in; the body is then empty. */
  discardsBody?: boolean;
}

export interface IGuardedResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: AsyncIterable<Uint8Array>;
}

/** The requests of one operation; they share one deadline and one byte budget. */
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
  readonly #userAgent: string;

  constructor(deps: IGuardedHttpsTransportDeps) {
    this.#lookup = createPinnedLookup(deps.resolveHost, deps.isAllowedAddress);
    this.#isAllowedAddress = deps.isAllowedAddress;
    this.#limits = deps.limits;
    this.#userAgent = deps.userAgent;
  }

  open(target: IGuardedTarget): IGuardedOperation {
    return new HttpsOperation({
      ...target,
      lookup: this.#lookup,
      isAllowedAddress: this.#isAllowedAddress,
      limits: this.#limits,
      userAgent: this.#userAgent,
    });
  }
}

interface IHttpsOperationDeps extends IGuardedTarget {
  lookup: LookupFunction;
  isAllowedAddress: AddressPolicy;
  limits: ITransportLimits;
  userAgent: string;
}

class HttpsOperation implements IGuardedOperation {
  readonly #origin: string;
  readonly #lookup: LookupFunction;
  readonly #isAllowedAddress: AddressPolicy;
  readonly #limits: ITransportLimits;
  readonly #userAgent: string;
  readonly #signal: AbortSignal | undefined;
  readonly #onAbort = (): void => {
    this.#stop(TransportFailures.ABORTED);
  };
  readonly #openRequests = new Set<ClientRequest>();
  readonly #deadline: NodeJS.Timeout;
  #credentialHeaders: Readonly<Record<string, string>>;
  #receivedBytes = 0;
  #receivedPieces = 0;
  #informationalAnswers = 0;
  #stopReason: UpstreamRequestError | null = null;

  constructor(deps: IHttpsOperationDeps) {
    this.#origin = deps.origin;
    this.#credentialHeaders = deps.credentialHeaders;
    this.#lookup = deps.lookup;
    this.#isAllowedAddress = deps.isAllowedAddress;
    this.#limits = deps.limits;
    this.#deadline = setTimeout(() => {
      this.#stop(TransportFailures.TIMEOUT);
    }, deps.limits.operationMs);
    this.#userAgent = deps.userAgent;
    this.#signal = deps.signal;
    if (deps.signal?.aborted === true) {
      this.#onAbort();
    } else {
      deps.signal?.addEventListener("abort", this.#onAbort, { once: true });
    }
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
    if (request.discardsBody === true) {
      response.destroy();
      return { status: response.statusCode ?? 0, headers: response.headers, body: emptyBody() };
    }
    return {
      status: response.statusCode ?? 0,
      headers: response.headers,
      body: this.#readBody(response),
    };
  }

  close(): void {
    this.#stop(TransportFailures.UNREACHABLE);
  }

  #stop(failure: TransportFailure): void {
    this.#stopReason ??= new UpstreamRequestError(failure);
    clearTimeout(this.#deadline);
    this.#signal?.removeEventListener("abort", this.#onAbort);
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
      throw new UpstreamRequestError(TransportFailures.INVALID_RESPONSE);
    }
    // Security: Node calls no lookup for an IP address, so it is checked here.
    const host = hostOf(url);
    if (isIP(host) !== 0 && !this.#isAllowedAddress(host)) {
      throw new UpstreamRequestError(TransportFailures.BLOCKED_ADDRESS);
    }
  }

  #send({ method, url, headers, body }: IGuardedRequest): Promise<IncomingMessage> {
    return new Promise((resolve, reject) => {
      let phaseFailure: TransportFailure = TransportFailures.UNREACHABLE;
      const outgoing = httpsRequest({
        host: hostOf(url),
        port: url.port === "" ? DEFAULT_HTTPS_PORT : Number(url.port),
        path: url.pathname + url.search,
        method,
        // Security: the last name wins, so a caller cannot replace a fixed or credential header.
        headers: {
          ...headers,
          "user-agent": this.#userAgent,
          ...ACCEPTED_ENCODING,
          ...this.#credentialHeaders,
        },
        lookup: this.#lookup,
        // Security: a new agent per request, so no proxy from the environment and no reused socket.
        agent: false,
        // Security: set here, because an environment variable can turn the default off.
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
      });
      this.#openRequests.add(outgoing);
      const connectTimer = setTimeout(() => {
        outgoing.destroy(new UpstreamRequestError(TransportFailures.TIMEOUT));
      }, this.#limits.connectMs);
      let stopSilenceTimer = (): void => undefined;
      outgoing.once("socket", (socket) => {
        socket.once("connect", () => {
          phaseFailure = TransportFailures.TLS_FAILED;
        });
        socket.once("secureConnect", () => {
          phaseFailure = TransportFailures.UNREACHABLE;
          clearTimeout(connectTimer);
          stopSilenceTimer = this.#startSilenceTimer(outgoing);
        });
      });
      outgoing.on("information", () => {
        this.#informationalAnswers += 1;
        if (this.#informationalAnswers > MAX_INFORMATIONAL_ANSWERS) {
          outgoing.destroy(new UpstreamRequestError(TransportFailures.INVALID_RESPONSE));
        }
      });
      outgoing.on("error", (error) => {
        reject(this.#asRequestError(error, phaseFailure));
      });
      outgoing.once("close", () => {
        clearTimeout(connectTimer);
        stopSilenceTimer();
        this.#openRequests.delete(outgoing);
        // Security: Node closes a 101 answer without an error, so only this ends the wait.
        reject(this.#asRequestError(null, TransportFailures.INVALID_RESPONSE));
      });
      outgoing.once("response", (response) => {
        stopSilenceTimer();
        // Without a listener, a connection lost before the body is read could crash the process.
        response.on("error", () => undefined);
        // Node goes on with what has arrived, so a refused request can still get its response.
        if (!outgoing.destroyed) {
          resolve(response);
        }
      });
      outgoing.end(body);
    });
  }

  /** Returns the function that stops the timer. */
  #startSilenceTimer(stream: ClientRequest | IncomingMessage): () => void {
    const { silenceMs } = this.#limits;
    if (silenceMs === undefined) {
      return () => undefined;
    }
    const timer = setTimeout(() => {
      stream.destroy(new UpstreamRequestError(TransportFailures.TIMEOUT));
    }, silenceMs);
    return () => {
      clearTimeout(timer);
    };
  }

  // The timer runs only while a chunk is awaited, so a slow reader is not the upstream's silence.
  async *#chunksOf(response: IncomingMessage): AsyncGenerator<Buffer, void, undefined> {
    const chunks = this.#counted(response)[Symbol.asyncIterator]();
    try {
      for (;;) {
        const stopSilenceTimer = this.#startSilenceTimer(response);
        const next = await chunks.next().finally(stopSilenceTimer);
        if (next.done === true) {
          return;
        }
        yield next.value;
      }
    } finally {
      await chunks.return?.();
    }
  }

  // A stream of its own, because Node joins small chunks before a reader could count them.
  #counted(response: IncomingMessage): AsyncIterable<Buffer> {
    const counter = new Transform({
      transform: (chunk: Buffer, _encoding, done) => {
        this.#receivedBytes += chunk.length;
        this.#receivedPieces += 1;
        const maxPieces = FREE_PIECES + this.#receivedBytes / BYTES_PER_MORE_PIECE;
        const isTooLarge =
          this.#receivedBytes > this.#limits.maxResponseBytes || this.#receivedPieces > maxPieces;
        if (isTooLarge) {
          done(new UpstreamRequestError(TransportFailures.TOO_LARGE));
        } else {
          done(null, chunk);
        }
      },
    });
    pipeline(response, counter, () => {
      // The reader of the counter gets every error.
    });
    return counter;
  }

  #checkResponse(response: IncomingMessage): void {
    const status = response.statusCode ?? 0;
    // Security: a redirect could point at an internal host.
    if (status >= 300 && status < 400) {
      throw new UpstreamRequestError(TransportFailures.REDIRECT_REFUSED);
    }
    const encoding = response.headers["content-encoding"]?.trim().toLowerCase() ?? "identity";
    if (encoding !== "identity") {
      throw new UpstreamRequestError(TransportFailures.INVALID_RESPONSE);
    }
    const declaredBytes = Number(response.headers["content-length"] ?? 0);
    if (this.#receivedBytes + declaredBytes > this.#limits.maxResponseBytes) {
      throw new UpstreamRequestError(TransportFailures.TOO_LARGE);
    }
  }

  async *#readBody(response: IncomingMessage): AsyncGenerator<Uint8Array, void, undefined> {
    try {
      yield* this.#chunksOf(response);
      // Security: a stream we cut at the deadline can look complete, so it is checked here.
      if (this.#stopReason !== null) {
        throw this.#stopReason;
      }
    } catch (error) {
      throw this.#asRequestError(error, TransportFailures.UNREACHABLE);
    }
  }

  #asRequestError(error: unknown, otherwise: TransportFailure): UpstreamRequestError {
    if (this.#stopReason !== null) {
      return this.#stopReason;
    }
    if (error instanceof UpstreamRequestError) {
      return error;
    }
    return new UpstreamRequestError(
      isHttpParseError(error) ? TransportFailures.INVALID_RESPONSE : otherwise,
    );
  }
}

async function* emptyBody(): AsyncGenerator<Uint8Array, void, undefined> {
  // Nothing to give: the connection is already closed.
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
