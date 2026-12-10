import type { QueryClient } from "@tanstack/react-query";
import { ApiError } from "../../../shared/api-client/api-error.ts";
import { createHttpClient, type HttpClient } from "../../../shared/api-client/http-client.ts";
import type { UnauthenticatedReason } from "../interfaces/auth.interfaces.ts";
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
  endSession(reason: UnauthenticatedReason): void;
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
  let sessionCounter = 0;

  const store = createSessionStore({
    onUserChanged: () => {
      options.queryClient.clear();
    },
  });

  function endSession(reason: UnauthenticatedReason): void {
    sessionCounter += 1;
    options.queryClient.clear();
    store.setUnauthenticated(reason);
  }

  const broadcast: SignOutBroadcast = createSignOutBroadcast(() => {
    endSession("signed-out");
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
      endSession("none");
    },
  });

  const coordinator = createRefreshCoordinator({
    httpClient,
    store,
    broadcast,
    getSessionCounter: () => sessionCounter,
    endSession,
  });

  return {
    apiBaseUrl: options.apiBaseUrl,
    store,
    httpClient,
    coordinator,
    boot(): Promise<void> {
      return bootSession(store, coordinator);
    },
    endSession,
    async signOut(): Promise<void> {
      try {
        await httpClient.request<undefined>("/api/v1/auth/logout", { method: "POST" });
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 401)) {
          throw error;
        }
      } finally {
        endSession("signed-out");
        broadcast.broadcastSignOut();
      }
    },
    connect(): () => void {
      return broadcast.connect();
    },
  };
}
