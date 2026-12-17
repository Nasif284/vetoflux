export interface SecretComparer {
  equal(a: string, b: string): boolean;
}
