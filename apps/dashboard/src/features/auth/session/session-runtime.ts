import type { QueryClient } from "@tanstack/react-query";
import { ApiError } from "../../../shared/api-client/api-error.ts";
import { createHttpClient, type IHttpClient } from "../../../shared/api-client/http-client.ts";
import type { UnauthenticatedReason } from "../interfaces/auth.interfaces.ts";
import { bootSession } from "./boot-session.ts";
import { createRefreshCoordinator, type IRefreshCoordinator } from "./refresh-coordinator.ts";
import { createSessionStore, type SessionStore } from "./session-store.ts";
import { createSignOutBroadcast, type ISignOutBroadcast } from "./sign-out-broadcast.ts";

export interface ISessionRuntime {
  readonly apiBaseUrl: string;
  readonly store: SessionStore;
  readonly httpClient: IHttpClient;
  readonly coordinator: IRefreshCoordinator;
  boot(): Promise<void>;
  endSession(reason: UnauthenticatedReason): void;
  signOut(): Promise<void>;
  connect(): () => void;
}

export interface ICreateSessionRuntimeOptions {
  readonly apiBaseUrl: string;
  readonly queryClient: QueryClient;
}

export function createSessionRuntime(options: ICreateSessionRuntimeOptions): ISessionRuntime {
  let sessionCounter = 0;

  const store = createSessionStore({
    onUserChanged: () => {
      options.queryClient.clear();
    },
  });

  function endSession(reason: UnauthenticatedReason): void {
    sessionCounter += 1;
    options.queryClient.clear();
    store.getState().setUnauthenticated(reason);
  }

  const broadcast: ISignOutBroadcast = createSignOutBroadcast(() => {
    endSession("signed-out");
  });

  const httpClient = createHttpClient({
    baseUrl: options.apiBaseUrl,
    getAccessToken: () => store.getState().getAccessToken(),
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
      }
      endSession("signed-out");
      broadcast.broadcastSignOut();
    },
    connect(): () => void {
      return broadcast.connect();
    },
  };
}
