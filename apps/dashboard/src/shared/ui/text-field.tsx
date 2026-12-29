import type { ChangeEventHandler, FocusEventHandler, ReactNode, Ref } from "react";
import { fieldDescribedBy, FormField } from "./form-field.tsx";

export interface ITextFieldProps {
  readonly id: string;
  readonly name?: string;
  readonly label: string;
  readonly type?: "text" | "email" | "url" | "date";
  readonly value?: string;
  readonly defaultValue?: string;
  readonly placeholder?: string;
  readonly autoComplete?: string;
  /** Only for `type="date"`: the days the picker offers, as `yyyy-mm-dd`. */
  readonly min?: string;
  readonly max?: string;
  readonly help?: string;
  readonly error?: string;
  readonly disabled?: boolean;
  readonly required?: boolean;
  readonly icon?: ReactNode;
  readonly className?: string;
  readonly inputRef?: Ref<HTMLInputElement>;
  readonly onChange?: ChangeEventHandler<HTMLInputElement>;
  readonly onBlur?: FocusEventHandler<HTMLInputElement>;
}

export function TextField({
  id,
  name,
  label,
  type = "text",
  value,
  defaultValue,
  placeholder,
  autoComplete,
  min,
  max,
  help,
  error,
  disabled = false,
  required = false,
  icon,
  className = "",
  inputRef,
  onChange,
  onBlur,
}: ITextFieldProps) {
  const hasError = error !== undefined;
  const describedBy = fieldDescribedBy(id, help, error);

  const borderClasses = disabled
    ? "bg-bg-muted border-border-strong text-text-tertiary cursor-not-allowed"
    : hasError
      ? "bg-bg-raised border-status-blocked text-text-primary focus-within:border-status-blocked"
      : "bg-bg-raised border-border-strong text-text-primary focus-within:border-text-primary";

  return (
    <FormField id={id} label={label} help={help} error={error} className={className}>
      <div
        className={`flex h-control w-full items-center gap-8 rounded-md border px-12 py-8 ${borderClasses}`}
      >
        {icon !== undefined ? (
          <span className="shrink-0 text-text-secondary" aria-hidden="true">
            {icon}
          </span>
        ) : null}
        <input
          ref={inputRef}
          id={id}
          name={name}
          type={type}
          value={value}
          defaultValue={defaultValue}
          placeholder={placeholder}
          autoComplete={autoComplete}
          min={min}
          max={max}
          disabled={disabled}
          required={required}
          aria-invalid={hasError || undefined}
          aria-describedby={describedBy}
          onChange={onChange}
          onBlur={onBlur}
          className="w-full min-w-0 bg-transparent text-body text-inherit placeholder:text-text-tertiary focus:outline-none disabled:cursor-not-allowed"
        />
      </div>
    </FormField>
  );
}
