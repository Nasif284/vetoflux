/** One outside dependency the service needs to serve requests (Postgres, later Redis or Kafka). */
export interface DependencyProbe {
  /** Shown in the readiness response, so it must not hold hosts, versions or secrets. */
  readonly name: string;
  /** Resolves when the dependency is usable; rejects otherwise. */
  check(): Promise<void>;
}
