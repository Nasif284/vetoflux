export interface ErrorDetail {
  field: string;
  rule: string;
}

export function copyErrorDetails(
  details: readonly ErrorDetail[] | undefined,
): readonly ErrorDetail[] | undefined {
  return details?.map(({ field, rule }) => Object.freeze({ field, rule }));
}
