import type {
  SessionData,
  SessionState,
  UnauthenticatedReason,
} from "../interfaces/auth.interfaces.ts";

export type SessionListener = () => void;

export interface SessionStore {
  getState(): SessionState;
  getAccessToken(): string | null;
  subscribe(listener: SessionListener): () => void;
  setBooting(): void;
  setAuthenticated(session: SessionData): void;
  setUnauthenticated(reason: UnauthenticatedReason): void;
  setBootFailed(): void;
}

export interface CreateSessionStoreOptions {
  readonly onUserChanged?: () => void;
}

/**
 * In-memory session store. Access tokens never touch browser storage.
 */
export function createSessionStore(options: CreateSessionStoreOptions = {}): SessionStore {
  let state: SessionState = { status: "unknown" };
  let previousUserId: string | null = null;
  const listeners = new Set<SessionListener>();

  function emit(): void {
    for (const listener of listeners) {
      listener();
    }
  }

  return {
    getState(): SessionState {
      return state;
    },
    getAccessToken(): string | null {
      return state.status === "authenticated" ? state.session.accessToken : null;
    },
    subscribe(listener: SessionListener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setBooting(): void {
      state = { status: "booting" };
      emit();
    },
    setAuthenticated(session: SessionData): void {
      if (previousUserId !== null && previousUserId !== session.user.id) {
        options.onUserChanged?.();
      }
      previousUserId = session.user.id;
      state = { status: "authenticated", session };
      emit();
    },
    setUnauthenticated(reason: UnauthenticatedReason): void {
      state = { status: "unauthenticated", reason };
      emit();
    },
    setBootFailed(): void {
      state = { status: "boot-failed" };
      emit();
    },
  };
}
