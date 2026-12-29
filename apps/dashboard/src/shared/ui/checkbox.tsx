import { IconCheck } from "./icons/check.tsx";

export interface CheckboxProps {
  readonly label: string;
  /** Shown at the end of the line in the mono font, such as the name the API uses. */
  readonly code?: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly onChange: (checked: boolean) => void;
}

export function Checkbox({ label, code, checked, disabled = false, onChange }: CheckboxProps) {
  return (
    <label
      className={`flex w-full items-start gap-8 rounded-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-action-primary ${
        disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
      }`}
    >
      <input
        type="checkbox"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
        className="sr-only"
      />
      <span
        aria-hidden="true"
        className={`mt-2 flex h-[16px] w-[16px] shrink-0 items-center justify-center rounded-sm border ${
          checked
            ? "border-action-primary bg-action-primary text-action-on-primary"
            : "border-border-strong bg-bg-raised"
        }`}
      >
        {checked ? <IconCheck size={12} /> : null}
      </span>
      <span className="min-w-0 flex-1 text-body text-text-primary">{label}</span>
      {code !== undefined ? (
        <span className="self-center font-mono text-mono-small text-text-tertiary">{code}</span>
      ) : null}
    </label>
  );
}
