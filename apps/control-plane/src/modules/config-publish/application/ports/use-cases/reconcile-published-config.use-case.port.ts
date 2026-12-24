export interface ReconcilePublishedConfigResult {
  checked: number;
  requested: number;
  /** Workspaces that could not be checked or requested; the next run tries them again. */
  failed: number;
}

export interface ReconcilePublishedConfig {
  /** Asks for a new publication of every workspace the store lost. Throws when it is unreachable. */
  execute(): Promise<ReconcilePublishedConfigResult>;
}

export const RECONCILE_PUBLISHED_CONFIG = Symbol("ReconcilePublishedConfig");
