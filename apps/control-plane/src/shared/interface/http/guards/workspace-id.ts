const WORKSPACE_ID = /^ws_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function parseWorkspaceId(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  return WORKSPACE_ID.exec(value)?.[1];
}
