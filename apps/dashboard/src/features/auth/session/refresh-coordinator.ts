import { ApiError } from "../../../shared/api-client/api-error.ts";
import type { HttpClient } from "../../../shared/api-client/http-client.ts";
import type {
  SessionData,
  SessionResponse,
  UnauthenticatedReason,
} from "../interfaces/auth.interfaces.ts";
import type { SessionStore } from "./session-store.ts";
import type { SignOutBroadcast } from "./sign-out-broadcast.ts";

const REFRESH_LOCK_NAME = "vetoflux-refresh";

export function toSessionData(response: SessionResponse): SessionData {
  return {
    accessToken: response.access_token,
    expiresIn: response.expires_in,
    user: {
      id: response.user.id,
      email: response.user.email,
      displayName: response.user.display_name,
      emailVerifiedAt: response.user.email_verified_at,
    },
  };
}

export interface RefreshCoordinatorOptions {
  readonly httpClient: HttpClient;
  readonly store: SessionStore;
  readonly broadcast: SignOutBroadcast;
  readonly getSessionCounter: () => number;
  readonly endSession: (reason: UnauthenticatedReason) => void;
}

export interface RefreshCoordinator {
  refresh(): Promise<SessionData | null>;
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
  options: RefreshCoordinatorOptions,
): RefreshCoordinator {
  let inFlight: Promise<SessionData | null> | null = null;

  async function executeRefresh(): Promise<SessionData | null> {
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
      options.store.setAuthenticated(session);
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
    refresh(): Promise<SessionData | null> {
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
