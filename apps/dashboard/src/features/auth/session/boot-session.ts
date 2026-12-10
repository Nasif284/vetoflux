import type { RefreshCoordinator } from "./refresh-coordinator.ts";
import type { SessionStore } from "./session-store.ts";

/**
 * Attempts to restore a session on app load using the HttpOnly refresh cookie.
 */
export async function bootSession(
  store: SessionStore,
  coordinator: RefreshCoordinator,
): Promise<void> {
  const current = store.getState();
  if (current.status !== "unknown" && current.status !== "boot-failed") {
    return;
  }

  store.setBooting();
  try {
    await coordinator.refresh();
  } catch {
    if (store.getState().status === "booting") {
      store.setBootFailed();
    }
  }
}
