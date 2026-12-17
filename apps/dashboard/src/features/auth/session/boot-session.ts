import type { RefreshCoordinator } from "./refresh-coordinator.ts";
import type { SessionStore } from "./session-store.ts";

/**
 * Attempts to restore a session on app load using the HttpOnly refresh cookie.
 */
export async function bootSession(
  store: SessionStore,
  coordinator: RefreshCoordinator,
): Promise<void> {
  const current = store.getState().state;
  if (current.status !== "unknown" && current.status !== "boot-failed") {
    return;
  }

  store.getState().setBooting();
  try {
    await coordinator.refresh();
  } catch {
    if (store.getState().state.status === "booting") {
      store.getState().setBootFailed();
    }
  }
}
