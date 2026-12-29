export interface IDependencyProbe {
  readonly name: string;
  check(): Promise<void>;
}
