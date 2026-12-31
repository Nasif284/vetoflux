export const Verdicts = Object.freeze({
  ALLOW: "allow",
  BLOCK: "block",
} as const);

export type Verdict = (typeof Verdicts)[keyof typeof Verdicts];

export const VERDICT_VALUES: readonly Verdict[] = Object.freeze(Object.values(Verdicts));
