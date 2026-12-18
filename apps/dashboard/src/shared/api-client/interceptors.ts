import { isAxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from "axios";
import { buildApiErrorFromResponse, NetworkError } from "./api-error.ts";

declare module "axios" {
  export interface InternalAxiosRequestConfig {
    _vfRetried?: boolean;
  }
}

export interface InterceptorOptions {
  readonly getAccessToken: () => string | null;
  readonly onRefreshRequired: () => Promise<string | null>;
  readonly onUnauthenticated: () => void;
}

const AUTH_PATH_PREFIX = "/api/v1/auth/";

function isAuthPath(url: string | undefined): boolean {
  return typeof url === "string" && url.startsWith(AUTH_PATH_PREFIX);
}

export function attachInterceptors(instance: AxiosInstance, options: InterceptorOptions): void {
  instance.interceptors.request.use((config: InternalAxiosRequestConfig) => {
    const authEndpoint = isAuthPath(config.url);
    // Security: send cookies only to /api/v1/auth/* so the refresh cookie is scoped strictly.
    config.withCredentials = authEndpoint;

    if (authEndpoint) {
      config.headers.delete("Authorization");
    } else {
      const accessToken = options.getAccessToken();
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
      config.headers.set("Content-Type", null);
    }

    return config;
  });

  instance.interceptors.response.use(
    (response) => response,
    async (error: unknown) => {
      if (!isAxiosError(error) || error.response === undefined) {
        throw new NetworkError(error);
      }

      const apiError = buildApiErrorFromResponse(
        error.response.status,
        error.response.headers,
        error.response.data,
      );
      const originalRequest = error.config;
      const authEndpoint = isAuthPath(originalRequest?.url);

      if (!authEndpoint && apiError.status === 401) {
        if (
          apiError.code === "VF_TOKEN_EXPIRED" &&
          originalRequest !== undefined &&
          originalRequest._vfRetried !== true
        ) {
          originalRequest._vfRetried = true;
          const refreshedToken = await options.onRefreshRequired();
          if (refreshedToken !== null) {
            return instance.request(originalRequest);
          }
          throw apiError;
        }
        options.onUnauthenticated();
      }

      throw apiError;
    },
  );
}
