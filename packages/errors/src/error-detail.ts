export interface IErrorDetail {
  field: string;
  rule: string;
  /** Position inside the field's text, counted from 1. */
  line?: number;
  column?: number;
}

/** Security: properties listed one by one, so a submitted value never travels with a detail. */
export function copyErrorDetail({ field, rule, line, column }: IErrorDetail): IErrorDetail {
  return {
    field,
    rule,
    ...(line === undefined ? {} : { line }),
    ...(column === undefined ? {} : { column }),
  };
}

export function copyErrorDetails(
  details: readonly IErrorDetail[] | undefined,
): readonly IErrorDetail[] | undefined {
  return details?.map((detail) => Object.freeze(copyErrorDetail(detail)));
}
