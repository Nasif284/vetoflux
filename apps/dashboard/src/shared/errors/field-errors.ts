import type { ApiError } from "../api-client/api-error.ts";

export interface FieldMapping<TField extends string> {
  readonly field: TField;
  readonly message: (rule: string) => string;
}

export interface MappedFieldErrors<TField extends string> {
  readonly fieldErrors: Partial<Record<TField, string>>;
  readonly hasUnknownField: boolean;
}

/**
 * Maps `VF_VALIDATION_FAILED` details onto form fields.
 * Unknown fields or an empty details array flag `hasUnknownField` so the caller shows the form banner.
 */
export function toFieldErrors<TField extends string>(
  error: ApiError,
  fields: Readonly<Record<string, FieldMapping<TField> | undefined>>,
): MappedFieldErrors<TField> {
  const fieldErrors: Partial<Record<TField, string>> = {};
  let hasUnknownField = error.details.length === 0;

  for (const detail of error.details) {
    const mapping = fields[detail.field];
    if (mapping !== undefined) {
      fieldErrors[mapping.field] = mapping.message(detail.rule);
    } else {
      hasUnknownField = true;
    }
  }

  return { fieldErrors, hasUnknownField };
}
