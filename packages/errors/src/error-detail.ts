/** One failed input check: the field path and the rule name. Never the submitted value. */
export interface ErrorDetail {
  field: string;
  rule: string;
}

// Security: copy only field and rule, so a submitted value passed in by mistake (for example a
// password) can never reach a response or a log.
export function copyErrorDetails(
  details: readonly ErrorDetail[] | undefined,
): readonly ErrorDetail[] | undefined {
  return details?.map(({ field, rule }) => Object.freeze({ field, rule }));
}
