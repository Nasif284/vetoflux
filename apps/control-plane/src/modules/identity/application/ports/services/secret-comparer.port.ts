export interface SecretComparer {
  /** True only when both strings are equal, in time that does not depend on where they differ. */
  equal(a: string, b: string): boolean;
}
