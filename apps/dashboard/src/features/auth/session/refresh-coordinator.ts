import { ApiError } from "../../../shared/api-client/api-error.ts";
import type { IHttpClient } from "../../../shared/api-client/http-client.ts";
import type {
  ISessionData,
  SessionResponse,
  UnauthenticatedReason,
} from "../interfaces/auth.interfaces.ts";
import { toSessionData } from "../services/auth.service.ts";
import type { SessionStore } from "./session-store.ts";
import type { ISignOutBroadcast } from "./sign-out-broadcast.ts";

const REFRESH_LOCK_NAME = "vetoflux-refresh";

export interface IRefreshCoordinatorOptions {
  readonly httpClient: IHttpClient;
  readonly store: SessionStore;
  readonly broadcast: ISignOutBroadcast;
  readonly getSessionCounter: () => number;
  readonly endSession: (reason: UnauthenticatedReason) => void;
}

export interface IRefreshCoordinator {
  refresh(): Promise<ISessionData | null>;
}

async function runWithWebLock<T>(task: () => Promise<T>): Promise<T> {
  const locks: LockManager | undefined =
    typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (locks !== undefined) {
    // Security: serialize refresh across tabs so two tabs never replay the same rotated cookie.
    return locks.request(REFRESH_LOCK_NAME, task);
  }
  return task();
}

/**
 * Deduplicates refresh calls within a tab and serializes them across tabs via Web Locks.
 */
export function createRefreshCoordinator(
  options: IRefreshCoordinatorOptions,
): IRefreshCoordinator {
  let inFlight: Promise<ISessionData | null> | null = null;

  async function executeRefresh(): Promise<ISessionData | null> {
    const sessionCounter = options.getSessionCounter();
    try {
      const response = await options.httpClient.request<SessionResponse>(
        "/api/v1/auth/refresh",
        { method: "POST" },
      );
      if (options.getSessionCounter() !== sessionCounter) {
        return null;
      }
      const session = toSessionData(response);
      options.store.getState().setAuthenticated(session);
      return session;
    } catch (error) {
      if (options.getSessionCounter() !== sessionCounter) {
        return null;
      }
      if (error instanceof ApiError && error.status === 401) {
        if (error.code === "VF_REFRESH_REUSED") {
          options.endSession("session-ended");
          options.broadcast.broadcastSignOut();
          return null;
        }
        options.endSession("none");
        return null;
      }
      throw error;
    }
  }

  return {
    refresh(): Promise<ISessionData | null> {
      if (inFlight !== null) {
        return inFlight;
      }
      inFlight = runWithWebLock(executeRefresh).finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
  };
}
