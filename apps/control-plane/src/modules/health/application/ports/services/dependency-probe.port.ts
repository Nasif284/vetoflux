export interface DependencyProbe {
  readonly name: string;
  check(): Promise<void>;
}
