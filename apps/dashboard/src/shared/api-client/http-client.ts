import axios from "axios";
import { attachInterceptors } from "./interceptors.ts";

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
  readonly idempotencyKey?: string;
  readonly signal?: AbortSignal;
}

export interface HttpClient {
  request<TResponse>(path: string, options?: HttpRequestOptions): Promise<TResponse>;
}

const REQUEST_TIMEOUT_MS = 15_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createHttpClient(clientOptions: HttpClientOptions): HttpClient {
  const instance = axios.create({
    baseURL: clientOptions.baseUrl,
    adapter: "fetch",
  });

  attachInterceptors(instance, {
    getAccessToken: clientOptions.getAccessToken,
    onRefreshRequired: clientOptions.onRefreshRequired,
    onUnauthenticated: clientOptions.onUnauthenticated,
  });

  return {
    async request<TResponse>(path: string, options: HttpRequestOptions = {}): Promise<TResponse> {
      const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      const signal =
        options.signal !== undefined
          ? AbortSignal.any([options.signal, timeoutSignal])
          : timeoutSignal;

      const headers: Record<string, string | null> = {
        ...(options.idempotencyKey !== undefined
          ? { "Idempotency-Key": options.idempotencyKey }
          : {}),
        // Prevent Axios from sending application/x-www-form-urlencoded on bodyless requests.
        ...(options.body === undefined ? { "Content-Type": null } : {}),
      };

      const response = await instance.request<unknown>({
        url: path,
        method: options.method ?? "GET",
        data: options.body,
        headers,
        signal,
      });

      if (response.status === 204 || response.data === "") {
        return undefined as TResponse;
      }

      if (isRecord(response.data) && "data" in response.data) {
        if ("meta" in response.data) {
          return response.data as TResponse;
        }
        // Response types come from openapi.json, which the backend's tests check against real responses.
        return response.data["data"] as TResponse;
      }

      // MessageResponse ({ statusCode, message }) carries no data payload.
      return undefined as TResponse;
    },
  };
}
