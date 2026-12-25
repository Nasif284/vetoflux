export const LabelSources = Object.freeze({
  SUGGESTED: "suggested",
  CONFIRMED: "confirmed",
} as const);

export type LabelSource = (typeof LabelSources)[keyof typeof LabelSources];

export const LABEL_SOURCE_VALUES: readonly LabelSource[] = Object.freeze(
  Object.values(LabelSources),
);
