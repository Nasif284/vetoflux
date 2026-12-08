// One spelling only: "ws_" and the canonical lowercase UUID (docs/specs/s4-foundation.md §4.8).
const WORKSPACE_ID = /^ws_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** The database UUID inside a public `ws_…` ID, or undefined when the value is not one. */
export function parseWorkspaceId(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  return WORKSPACE_ID.exec(value)?.[1];
}
