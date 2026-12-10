import type { ChangeEventHandler, FocusEventHandler, ReactNode, Ref } from "react";
import { fieldDescribedBy, FormField } from "./form-field.tsx";

export interface TextFieldProps {
  readonly id: string;
  readonly name?: string;
  readonly label: string;
  readonly type?: "text" | "email" | "url";
  readonly value?: string;
  readonly defaultValue?: string;
  readonly placeholder?: string;
  readonly autoComplete?: string;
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
  help,
  error,
  disabled = false,
  required = false,
  icon,
  className = "",
  inputRef,
  onChange,
  onBlur,
}: TextFieldProps) {
  const hasError = error !== undefined;
  const describedBy = fieldDescribedBy(id, help, error);

  const borderClasses = disabled
    ? "bg-bg-muted border-border-strong text-text-tertiary cursor-not-allowed"
    : hasError
      ? "bg-bg-raised border-status-blocked text-text-primary focus-within:border-[1.5px] focus-within:border-status-blocked"
      : "bg-bg-raised border-border-strong text-text-primary focus-within:border-[1.5px] focus-within:border-text-primary";

  return (
    <FormField id={id} label={label} help={help} error={error} className={className}>
      <div
        className={`flex h-9 w-full items-center gap-2 rounded-md border px-3 py-2 ${borderClasses}`}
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
          disabled={disabled}
          required={required}
          aria-invalid={hasError || undefined}
          aria-describedby={describedBy}
          onChange={onChange}
          onBlur={onBlur}
          className="w-full min-w-0 bg-transparent text-sm leading-5 text-inherit placeholder:text-text-tertiary focus:outline-none disabled:cursor-not-allowed"
        />
      </div>
    </FormField>
  );
}
