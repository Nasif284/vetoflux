import axios from "axios";
import { attachInterceptors } from "./interceptors.ts";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface IHttpClientOptions {
  readonly baseUrl: string;
  readonly getAccessToken: () => string | null;
  readonly onRefreshRequired: () => Promise<string | null>;
  readonly onUnauthenticated: () => void;
}

export interface IHttpRequestOptions {
  readonly method?: HttpMethod;
  readonly body?: unknown;
  readonly idempotencyKey?: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface IHttpClient {
  request<TResponse>(path: string, options?: IHttpRequestOptions): Promise<TResponse>;
}

const REQUEST_TIMEOUT_MS = 15_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createHttpClient(clientOptions: IHttpClientOptions): IHttpClient {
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
    async request<TResponse>(path: string, options: IHttpRequestOptions = {}): Promise<TResponse> {
      const timeoutSignal = AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS);
      const signal =
        options.signal !== undefined
          ? AbortSignal.any([options.signal, timeoutSignal])
          : timeoutSignal;

      const headers: Record<string, string> = {
        ...(options.idempotencyKey !== undefined
          ? { "Idempotency-Key": options.idempotencyKey }
          : {}),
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
        return response.data["data"] as TResponse;
      }

      return undefined as TResponse;
    },
  };
}
