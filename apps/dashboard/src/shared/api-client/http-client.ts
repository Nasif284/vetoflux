import {
  ApiError,
  NetworkError,
  parseApiErrorCode,
  type ApiErrorDetail,
} from "./api-error.ts";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface HttpClientOptions {
  readonly baseUrl: string;
  readonly getAccessToken: () => string | null;
  readonly onRefreshRequired: () => Promise<string | null>;
  readonly onUnauthenticated: () => void;
}

export interface HttpRequestOptions {
  readonly method?: HttpMethod;
  readonly body?: unknown;
  readonly signal?: AbortSignal;
}

export interface HttpClient {
  request<TResponse>(path: string, options?: HttpRequestOptions): Promise<TResponse>;
}

const AUTH_PATH_PREFIX = "/api/v1/auth/";
const REQUEST_TIMEOUT_MS = 15_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRetryAfterSeconds(headerValue: string | null): number | null {
  if (headerValue === null) {
    return null;
  }
  const trimmed = headerValue.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function parseErrorDetails(raw: unknown): readonly ApiErrorDetail[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const details: ApiErrorDetail[] = [];
  for (const item of raw) {
    if (isRecord(item) && typeof item["field"] === "string" && typeof item["rule"] === "string") {
      details.push({ field: item["field"], rule: item["rule"] });
    }
  }
  return details;
}

async function parseJsonSafely(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.trim().length === 0) {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function buildApiError(response: Response, payload: unknown): ApiError {
  const headerRequestId = response.headers.get("x-request-id");
  const retryAfterSeconds = parseRetryAfterSeconds(response.headers.get("retry-after"));

  if (isRecord(payload)) {
    const code = parseApiErrorCode(payload["code"]);
    const requestId =
      typeof payload["request_id"] === "string" ? payload["request_id"] : headerRequestId;
    const retryable = typeof payload["retryable"] === "boolean" ? payload["retryable"] : false;
    const details = parseErrorDetails(payload["details"]);

    return new ApiError({
      status: response.status,
      code,
      requestId,
      retryable,
      retryAfterSeconds,
      details,
    });
  }

  return new ApiError({
    status: response.status,
    code: "UNKNOWN_ERROR",
    requestId: headerRequestId,
    retryable: response.status >= 500,
    retryAfterSeconds,
    details: [],
  });
}

function buildRequestInit(
  path: string,
  options: HttpRequestOptions,
  accessToken: string | null,
): RequestInit {
  const method = options.method ?? "GET";
  const headers = new Headers();
  const isAuthEndpoint = path.startsWith(AUTH_PATH_PREFIX);

  if (accessToken !== null && !isAuthEndpoint) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  let encodedBody: string | undefined;
  if (options.body !== undefined) {
    // Only set Content-Type when sending a body; refresh and logout must send neither.
    headers.set("Content-Type", "application/json");
    encodedBody = JSON.stringify(options.body);
  }

  const init: RequestInit = {
    method,
    headers,
    // Security: send cookies only to /api/v1/auth/* so the refresh cookie is scoped strictly.
    credentials: isAuthEndpoint ? "include" : "omit",
  };

  if (encodedBody !== undefined) {
    init.body = encodedBody;
  }
  const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  init.signal =
    options.signal !== undefined
      ? AbortSignal.any([options.signal, timeoutSignal])
      : timeoutSignal;

  return init;
}

export function createHttpClient(clientOptions: HttpClientOptions): HttpClient {
  async function executeFetch(url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetch(url, init);
    } catch (error) {
      throw new NetworkError(error);
    }
  }

  async function requestWithRetry<TResponse>(
    path: string,
    options: HttpRequestOptions,
    hasRetried: boolean,
  ): Promise<TResponse> {
    const url = `${clientOptions.baseUrl}${path}`;
    const isAuthEndpoint = path.startsWith(AUTH_PATH_PREFIX);
    const init = buildRequestInit(path, options, clientOptions.getAccessToken());
    const response = await executeFetch(url, init);

    if (response.ok) {
      const payload = await parseJsonSafely(response);
      // Response types come from openapi.json, which the backend's tests check against real responses.
      return payload as TResponse;
    }

    const errorPayload = await parseJsonSafely(response);
    const apiError = buildApiError(response, errorPayload);

    if (!isAuthEndpoint && apiError.status === 401) {
      if (apiError.code === "VF_TOKEN_EXPIRED" && !hasRetried) {
        const refreshedToken = await clientOptions.onRefreshRequired();
        if (refreshedToken !== null) {
          return requestWithRetry<TResponse>(path, options, true);
        }
        throw apiError;
      }
      clientOptions.onUnauthenticated();
    }

    throw apiError;
  }

  return {
    request<TResponse>(path: string, options: HttpRequestOptions = {}): Promise<TResponse> {
      return requestWithRetry<TResponse>(path, options, false);
    },
  };
}
