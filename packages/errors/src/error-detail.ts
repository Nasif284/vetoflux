export interface IErrorDetail {
  field: string;
  rule: string;
}

export function copyErrorDetails(
  details: readonly IErrorDetail[] | undefined,
): readonly IErrorDetail[] | undefined {
  return details?.map(({ field, rule }) => Object.freeze({ field, rule }));
}
