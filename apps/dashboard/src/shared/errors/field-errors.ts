import type { ApiError } from "../api-client/api-error.ts";

export interface IFieldMapping<TField extends string> {
  readonly field: TField;
  readonly message: (rule: string) => string;
}

export interface IMappedFieldErrors<TField extends string> {
  readonly fieldErrors: Partial<Record<TField, string>>;
  readonly hasUnknownField: boolean;
}

export function toFieldErrors<TField extends string>(
  error: ApiError,
  fields: Readonly<Record<string, IFieldMapping<TField> | undefined>>,
): IMappedFieldErrors<TField> {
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

export function hasFieldErrors(
  fieldErrors: Partial<Record<string, string>> | undefined,
): fieldErrors is Partial<Record<string, string>> {
  return fieldErrors !== undefined && Object.keys(fieldErrors).length > 0;
}

/** For a form that is gone: its messages as sentences in one text. */
export function joinFieldErrors(fieldErrors: Partial<Record<string, string>>): string {
  const messages = Object.values(fieldErrors).filter((message) => message !== undefined);
  return [...new Set(messages)].map((message) => message.replace(/\.?$/, ".")).join(" ");
}

export function applyFieldErrors<TField extends string>(
  fieldErrors: Partial<Record<TField, string>> | undefined,
  fieldOrder: readonly TField[],
  setFieldError: (field: TField, message: string, shouldFocus: boolean) => void,
): void {
  if (fieldErrors === undefined) {
    return;
  }
  let focused = false;
  for (const field of fieldOrder) {
    const message = fieldErrors[field];
    if (message !== undefined) {
      setFieldError(field, message, !focused);
      focused = true;
    }
  }
}
