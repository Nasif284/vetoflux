import type { QueryClient } from "@tanstack/react-query";
import { ApiError } from "../../../shared/api-client/api-error.ts";
import { createHttpClient, type HttpClient } from "../../../shared/api-client/http-client.ts";
import { bootSession } from "./boot-session.ts";
import { createRefreshCoordinator, type RefreshCoordinator } from "./refresh-coordinator.ts";
import { createSessionStore, type SessionStore } from "./session-store.ts";
import { createSignOutBroadcast, type SignOutBroadcast } from "./sign-out-broadcast.ts";

export interface SessionRuntime {
  readonly apiBaseUrl: string;
  readonly store: SessionStore;
  readonly httpClient: HttpClient;
  readonly coordinator: RefreshCoordinator;
  boot(): Promise<void>;
  signOut(): Promise<void>;
  connect(): () => void;
}

export interface CreateSessionRuntimeOptions {
  readonly apiBaseUrl: string;
  readonly queryClient: QueryClient;
}

/**
 * Wires the in-memory session store, cross-tab sign-out broadcast, refresh coordinator,
 * and HTTP client for a single browser tab instance.
 */
export function createSessionRuntime(options: CreateSessionRuntimeOptions): SessionRuntime {
  const store = createSessionStore();

  const broadcast: SignOutBroadcast = createSignOutBroadcast(() => {
    options.queryClient.clear();
    store.setUnauthenticated("signed-out");
  });

  const httpClient = createHttpClient({
    baseUrl: options.apiBaseUrl,
    getAccessToken: () => store.getAccessToken(),
    onRefreshRequired: async () => {
      try {
        const refreshed = await coordinator.refresh();
        return refreshed !== null ? refreshed.accessToken : null;
      } catch {
        return null;
      }
    },
    onUnauthenticated: () => {
      options.queryClient.clear();
      store.setUnauthenticated("none");
    },
  });

  const coordinator = createRefreshCoordinator({
    httpClient,
    store,
    broadcast,
    onSessionEnded: () => {
      options.queryClient.clear();
    },
  });

  return {
    apiBaseUrl: options.apiBaseUrl,
    store,
    httpClient,
    coordinator,
    boot(): Promise<void> {
      return bootSession(store, coordinator);
    },
    async signOut(): Promise<void> {
      try {
        await httpClient.request<undefined>("/api/v1/auth/logout", { method: "POST" });
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 401)) {
          throw error;
        }
      } finally {
        options.queryClient.clear();
        store.setUnauthenticated("signed-out");
        broadcast.broadcastSignOut();
      }
    },
    connect(): () => void {
      return broadcast.connect();
    },
  };
}
