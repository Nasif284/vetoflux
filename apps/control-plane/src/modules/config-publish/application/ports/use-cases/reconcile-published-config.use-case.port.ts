export interface IReconcilePublishedConfigResult {
  checked: number;
  requested: number;
  /** Workspaces that could not be checked or requested; the next run tries them again. */
  failed: number;
}

export interface IReconcilePublishedConfig {
  /** Republishes config the store lost or holds wrongly. Throws when it is unreachable. */
  execute(): Promise<IReconcilePublishedConfigResult>;
}

export const RECONCILE_PUBLISHED_CONFIG = Symbol("ReconcilePublishedConfig");
