import { IconCheck } from "./icons/check.tsx";

export interface ICheckboxProps {
  readonly label: string;
  /** Shown at the end of the line in the mono font, such as the name the API uses. */
  readonly code?: string;
  /** The label is a name the API uses, such as a tool: smaller, in the mono font. */
  readonly isCodeLabel?: boolean;
  /** The id of text beside the checkbox that belongs to it. */
  readonly describedBy?: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly onChange: (checked: boolean) => void;
}

export function Checkbox({
  label,
  code,
  isCodeLabel = false,
  describedBy,
  checked,
  disabled = false,
  onChange,
}: ICheckboxProps) {
  return (
    <label
      className={`flex w-full min-w-0 items-start gap-8 rounded-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-action-primary ${
        disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
      }`}
    >
      <input
        type="checkbox"
        aria-label={label}
        aria-describedby={describedBy}
        checked={checked}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
        className="sr-only"
      />
      <span
        aria-hidden="true"
        className={`${isCodeLabel ? "" : "mt-2"} flex h-[16px] w-[16px] shrink-0 items-center justify-center rounded-sm border ${
          checked
            ? "border-action-primary bg-action-primary text-action-on-primary"
            : "border-border-strong bg-bg-raised"
        }`}
      >
        {checked ? <IconCheck size={12} /> : null}
      </span>
      <span
        className={`min-w-0 flex-1 text-text-primary ${isCodeLabel ? "font-mono text-mono-small wrap-anywhere" : "text-body"}`}
      >
        {label}
      </span>
      {code !== undefined ? (
        <span className="self-center font-mono text-mono-small text-text-tertiary">{code}</span>
      ) : null}
    </label>
  );
}
