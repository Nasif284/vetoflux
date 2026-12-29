import type { ChangeEventHandler, FocusEventHandler, Ref } from "react";
import { fieldDescribedBy, FormField } from "./form-field.tsx";

export interface ITextareaProps {
  readonly id: string;
  readonly name?: string;
  readonly label: string;
  readonly value?: string;
  readonly defaultValue?: string;
  readonly placeholder?: string;
  readonly rows?: number;
  readonly help?: string;
  readonly error?: string;
  /** Marks the field as wrong when its message is somewhere else, at `describedBy`. */
  readonly isInvalid?: boolean;
  readonly describedBy?: string;
  readonly disabled?: boolean;
  readonly required?: boolean;
  readonly className?: string;
  readonly inputRef?: Ref<HTMLTextAreaElement>;
  readonly onChange?: ChangeEventHandler<HTMLTextAreaElement>;
  readonly onBlur?: FocusEventHandler<HTMLTextAreaElement>;
}

export function Textarea({
  id,
  name,
  label,
  value,
  defaultValue,
  placeholder,
  rows,
  help,
  error,
  isInvalid = false,
  describedBy = fieldDescribedBy(id, help, error),
  disabled = false,
  required = false,
  className = "",
  inputRef,
  onChange,
  onBlur,
}: ITextareaProps) {
  const hasError = isInvalid || error !== undefined;

  const stateClasses = disabled
    ? "bg-bg-muted border-border-strong text-text-tertiary cursor-not-allowed resize-none"
    : hasError
      ? "bg-bg-raised border-status-blocked text-text-primary resize-y"
      : "bg-bg-raised border-border-strong text-text-primary focus:border-text-primary resize-y";

  return (
    <FormField id={id} label={label} help={help} error={error} className={className}>
      <textarea
        ref={inputRef}
        id={id}
        name={name}
        value={value}
        defaultValue={defaultValue}
        placeholder={placeholder}
        rows={rows}
        disabled={disabled}
        required={required}
        aria-invalid={hasError || undefined}
        aria-describedby={describedBy}
        onChange={onChange}
        onBlur={onBlur}
        className={`block min-h-[88px] w-full rounded-md border px-12 py-8 text-body placeholder:text-text-tertiary focus:outline-none ${stateClasses}`}
      />
    </FormField>
  );
}
