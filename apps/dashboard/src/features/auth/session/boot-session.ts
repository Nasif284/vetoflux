import type { IRefreshCoordinator } from "./refresh-coordinator.ts";
import type { SessionStore } from "./session-store.ts";

export async function bootSession(
  store: SessionStore,
  coordinator: IRefreshCoordinator,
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
