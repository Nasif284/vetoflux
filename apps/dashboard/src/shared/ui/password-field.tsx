import { Eye, EyeOff } from "lucide-react";
import { useState, type ChangeEventHandler, type FocusEventHandler, type Ref } from "react";
import { fieldDescribedBy, FormField } from "./form-field.tsx";

export interface PasswordFieldProps {
  readonly id: string;
  readonly name?: string;
  readonly label: string;
  readonly value?: string;
  readonly defaultValue?: string;
  readonly placeholder?: string;
  readonly autoComplete?: "current-password" | "new-password";
  readonly help?: string;
  readonly error?: string;
  readonly disabled?: boolean;
  readonly required?: boolean;
  readonly className?: string;
  readonly inputRef?: Ref<HTMLInputElement>;
  readonly onChange?: ChangeEventHandler<HTMLInputElement>;
  readonly onBlur?: FocusEventHandler<HTMLInputElement>;
}

export function PasswordField({
  id,
  name,
  label,
  value,
  defaultValue,
  placeholder,
  autoComplete = "current-password",
  help,
  error,
  disabled = false,
  required = false,
  className = "",
  inputRef,
  onChange,
  onBlur,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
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
        <input
          ref={inputRef}
          id={id}
          name={name}
          type={visible ? "text" : "password"}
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
        <button
          type="button"
          disabled={disabled}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          onClick={() => {
            setVisible((prev) => !prev);
          }}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-text-secondary hover:text-text-primary cursor-pointer disabled:pointer-events-none"
        >
          {visible ? <EyeOff size={16} strokeWidth={1.5} /> : <Eye size={16} strokeWidth={1.5} />}
        </button>
      </div>
    </FormField>
  );
}
