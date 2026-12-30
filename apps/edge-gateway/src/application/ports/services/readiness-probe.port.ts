export interface IReadinessProbe {
  /** Rejects when Redis does not answer. */
  pingRedis(): Promise<void>;
  /** True while the subscription to config changes is up. */
  isSubscribed(): boolean;
}
