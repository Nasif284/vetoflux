export interface IApplyPendingRevocationsResult {
  /** Workspaces waiting to be published, also those whose revocations were applied before. */
  pending: number;
  /** How long the oldest pending publication has waited; null when there is none. */
  oldestPendingMs: number | null;
  /** Workspaces whose revocations could not be applied; a later run tries them again. */
  failed: number;
}

export interface IApplyPendingRevocations {
  /** Removes the revoked keys of every pending workspace. Throws when the store is unreachable. */
  execute(): Promise<IApplyPendingRevocationsResult>;
}

export const APPLY_PENDING_REVOCATIONS = Symbol("ApplyPendingRevocations");
