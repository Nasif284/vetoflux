import { createStore, type StoreApi } from "zustand/vanilla";
import type {
  ISessionData,
  SessionState,
  UnauthenticatedReason,
} from "../interfaces/auth.interfaces.ts";

export interface ISessionStoreState {
  readonly state: SessionState;
  getAccessToken(): string | null;
  setBooting(): void;
  setAuthenticated(session: ISessionData): void;
  setUnauthenticated(reason: UnauthenticatedReason): void;
  setBootFailed(): void;
}

export type SessionStore = StoreApi<ISessionStoreState>;

export interface ICreateSessionStoreOptions {
  readonly onUserChanged?: () => void;
}

/**
 * In-memory Zustand session store. Access tokens never touch browser storage.
 */
export function createSessionStore(options: ICreateSessionStoreOptions = {}): SessionStore {
  let previousUserId: string | null = null;

  return createStore<ISessionStoreState>()((set, get) => ({
    state: { status: "unknown" },
    getAccessToken(): string | null {
      const current = get().state;
      return current.status === "authenticated" ? current.session.accessToken : null;
    },
    setBooting(): void {
      set({ state: { status: "booting" } });
    },
    setAuthenticated(session: ISessionData): void {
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
