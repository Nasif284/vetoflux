import { createStore, type StoreApi } from "zustand/vanilla";
import type {
  SessionData,
  SessionState,
  UnauthenticatedReason,
} from "../interfaces/auth.interfaces.ts";

export interface SessionStoreState {
  readonly state: SessionState;
  getAccessToken(): string | null;
  setBooting(): void;
  setAuthenticated(session: SessionData): void;
  setUnauthenticated(reason: UnauthenticatedReason): void;
  setBootFailed(): void;
}

export type SessionStore = StoreApi<SessionStoreState>;

export interface CreateSessionStoreOptions {
  readonly onUserChanged?: () => void;
}

/**
 * In-memory Zustand session store. Access tokens never touch browser storage.
 */
export function createSessionStore(options: CreateSessionStoreOptions = {}): SessionStore {
  let previousUserId: string | null = null;

  return createStore<SessionStoreState>()((set, get) => ({
    state: { status: "unknown" },
    getAccessToken(): string | null {
      const current = get().state;
      return current.status === "authenticated" ? current.session.accessToken : null;
    },
    setBooting(): void {
      set({ state: { status: "booting" } });
    },
    setAuthenticated(session: SessionData): void {
      if (previousUserId !== null && previousUserId !== session.user.id) {
        options.onUserChanged?.();
      }
      previousUserId = session.user.id;
      set({ state: { status: "authenticated", session } });
    },
    setUnauthenticated(reason: UnauthenticatedReason): void {
      set({ state: { status: "unauthenticated", reason } });
    },
    setBootFailed(): void {
      set({ state: { status: "boot-failed" } });
    },
  }));
}
