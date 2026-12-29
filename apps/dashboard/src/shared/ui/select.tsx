import type { ChangeEventHandler, FocusEventHandler, Ref } from "react";
import { fieldDescribedBy, FormField } from "./form-field.tsx";
import { IconChevronsUpDown } from "./icons/chevrons-up-down.tsx";

export interface ISelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface ISelectProps {
  readonly id: string;
  readonly name?: string;
  readonly label?: string;
  readonly ariaLabel?: string;
  readonly value?: string;
  readonly defaultValue?: string;
  readonly disabled?: boolean;
  readonly help?: string;
  readonly error?: string;
  readonly size?: "md" | "sm";
  readonly options: readonly ISelectOption[];
  readonly selectRef?: Ref<HTMLSelectElement>;
  readonly onChange?: ChangeEventHandler<HTMLSelectElement>;
  readonly onBlur?: FocusEventHandler<HTMLSelectElement>;
  readonly className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ISelectProps["size"]>, string> = {
  md: "h-control px-12 py-8 text-body",
  sm: "h-control-sm px-8 py-4 text-small",
};

export function Select({
  id,
  name,
  label,
  ariaLabel,
  value,
  defaultValue,
  disabled = false,
  help,
  error,
  size = "md",
  options,
  selectRef,
  onChange,
  onBlur,
  className = "",
}: ISelectProps) {
  const hasError = error !== undefined;
  const describedBy = fieldDescribedBy(id, help, error);

  const borderClasses = disabled
    ? "bg-bg-muted border-border-strong text-text-tertiary cursor-not-allowed"
    : hasError
      ? "bg-bg-raised border-status-blocked text-text-primary focus-within:border-status-blocked"
      : "bg-bg-raised border-border-strong text-text-primary focus-within:border-text-primary";

  const control = (
    <div
      className={`relative flex w-full items-center rounded-md border ${borderClasses} ${SIZE_CLASSES[size]} ${label === undefined ? className : ""}`.trim()}
    >
      <select
        ref={selectRef}
        id={id}
        name={name}
        value={value}
        defaultValue={defaultValue}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={hasError || undefined}
        aria-describedby={describedBy}
        onChange={onChange}
        onBlur={onBlur}
        className="w-full min-w-0 appearance-none bg-transparent pr-24 text-inherit focus:outline-none disabled:cursor-not-allowed"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      <span
        className="pointer-events-none absolute right-8 flex items-center text-text-secondary"
        aria-hidden="true"
      >
        <IconChevronsUpDown size={16} />
      </span>
    </div>
  );

  if (label === undefined) {
    return control;
  }

  return (
    <FormField id={id} label={label} help={help} error={error} className={className}>
      {control}
    </FormField>
  );
}
