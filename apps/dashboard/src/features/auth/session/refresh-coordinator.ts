import { ApiError } from "../../../shared/api-client/api-error.ts";
import type { HttpClient } from "../../../shared/api-client/http-client.ts";
import type { components } from "../../../shared/api-client/schema.gen.ts";
import type { SessionData } from "../model.ts";
import type { SessionStore } from "./session-store.ts";
import type { SignOutBroadcast } from "./sign-out-broadcast.ts";

type SessionResponse = components["schemas"]["SessionResponse"];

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
  readonly onSessionEnded: () => void;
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
    try {
      const response = await options.httpClient.request<SessionResponse>(
        "/api/v1/auth/refresh",
        { method: "POST" },
      );
      const session = toSessionData(response);
      options.store.setAuthenticated(session);
      return session;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        if (error.code === "VF_REFRESH_REUSED") {
          options.store.setUnauthenticated("session-ended");
          options.onSessionEnded();
          options.broadcast.broadcastSignOut();
          return null;
        }
        options.store.setUnauthenticated("none");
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
