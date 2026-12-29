import type { IUpstreamSummary } from "../interfaces/upstreams.interfaces.ts";

/** Where a new credential goes and how it is sent: equal texts mean the same target. */
export function rotationTarget({ baseUrl, authType, authHeaderName }: IUpstreamSummary): string {
  return JSON.stringify([baseUrl, authType, authHeaderName]);
}

/** The server has another address or auth type than the one on screen; nothing was sent. */
export class RotationTargetChangedError extends Error {}

/** The current address could not be read; nothing was sent. */
export class RotationTargetUnknownError extends Error {}
