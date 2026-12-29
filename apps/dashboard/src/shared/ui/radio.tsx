export interface IRadioProps {
  readonly id?: string;
  readonly name: string;
  readonly value: string;
  readonly label: string;
  readonly description?: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly onChange: () => void;
  readonly className?: string;
}

export function Radio({
  id,
  name,
  value,
  label,
  description,
  checked,
  disabled = false,
  onChange,
  className = "",
}: IRadioProps) {
  return (
    <label
      htmlFor={id}
      className={`flex items-start gap-8 ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"} ${className}`.trim()}
    >
      <input
        id={id}
        type="radio"
        name={name}
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="sr-only"
      />
      <span
        aria-hidden="true"
        className={`mt-2 flex h-[16px] w-[16px] shrink-0 items-center justify-center rounded-full border ${
          checked
            ? "border-action-primary bg-action-primary"
            : "border-border-strong bg-bg-raised"
        }`}
      >
        {checked ? <span className="h-[6px] w-[6px] rounded-full bg-action-on-primary" /> : null}
      </span>
      <span className="flex min-w-0 flex-col gap-2">
        <span className="text-body text-text-primary">{label}</span>
        {description !== undefined ? (
          <span className="text-small text-text-secondary">{description}</span>
        ) : null}
      </span>
    </label>
  );
}
