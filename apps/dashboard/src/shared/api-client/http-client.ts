import axios, { isAxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { ApiError, NetworkError, parseApiErrorCode, type ApiErrorDetail } from "./api-error.ts";

declare module "axios" {
  export interface InternalAxiosRequestConfig {
    _vfRetried?: boolean;
  }
}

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

function readResponseHeader(headers: AxiosResponse["headers"], name: string): string | null {
  const value: unknown = headers[name.toLowerCase()];
  if (typeof value === "string") {
    return value;
  }
  return null;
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

function buildApiError(response: AxiosResponse<unknown>): ApiError {
  const headerRequestId = readResponseHeader(response.headers, "x-request-id");
  const retryAfterSeconds = parseRetryAfterSeconds(
    readResponseHeader(response.headers, "retry-after"),
  );
  const payload = response.data;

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

function isAuthPath(url: string | undefined): boolean {
  return typeof url === "string" && url.startsWith(AUTH_PATH_PREFIX);
}

export function createHttpClient(clientOptions: HttpClientOptions): HttpClient {
  const instance = axios.create({
    baseURL: clientOptions.baseUrl,
    // Use the native fetch adapter so browser requests and test network fakes share one path.
    adapter: "fetch",
  });

  instance.interceptors.request.use((config: InternalAxiosRequestConfig) => {
    const authEndpoint = isAuthPath(config.url);
    // Security: send cookies only to /api/v1/auth/* so the refresh cookie is scoped strictly.
    config.withCredentials = authEndpoint;

    if (authEndpoint) {
      config.headers.delete("Authorization");
    } else {
      const accessToken = clientOptions.getAccessToken();
      if (accessToken !== null) {
        config.headers.set("Authorization", `Bearer ${accessToken}`);
      } else {
        config.headers.delete("Authorization");
      }
    }

    if (config.data !== undefined) {
      // Only set Content-Type when sending a body; refresh and logout must send neither.
      config.headers.set("Content-Type", "application/json");
    } else {
      config.headers.delete("Content-Type");
    }

    return config;
  });

  instance.interceptors.response.use(
    (response) => response,
    async (error: unknown) => {
      if (!isAxiosError(error) || error.response === undefined) {
        throw new NetworkError(error);
      }

      const apiError = buildApiError(error.response);
      const originalRequest = error.config;
      const authEndpoint = isAuthPath(originalRequest?.url);

      if (!authEndpoint && apiError.status === 401) {
        if (
          apiError.code === "VF_TOKEN_EXPIRED" &&
          originalRequest !== undefined &&
          originalRequest._vfRetried !== true
        ) {
          originalRequest._vfRetried = true;
          const refreshedToken = await clientOptions.onRefreshRequired();
          if (refreshedToken !== null) {
            return instance.request(originalRequest);
          }
          throw apiError;
        }
        clientOptions.onUnauthenticated();
      }

      throw apiError;
    },
  );

  return {
    async request<TResponse>(path: string, options: HttpRequestOptions = {}): Promise<TResponse> {
      const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      const signal =
        options.signal !== undefined
          ? AbortSignal.any([options.signal, timeoutSignal])
          : timeoutSignal;

      const response = await instance.request<unknown>({
        url: path,
        method: options.method ?? "GET",
        data: options.body,
        signal,
      });

      if (response.status === 204 || response.data === "") {
        return undefined as TResponse;
      }

      // Response types come from openapi.json, which the backend's tests check against real responses.
      return response.data as TResponse;
    },
  };
}
