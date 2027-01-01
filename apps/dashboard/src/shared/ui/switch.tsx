export interface ISwitchProps {
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly label: string;
  readonly onChange?: (checked: boolean) => void;
}

export function Switch({ checked, disabled = false, label, onChange }: ISwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        if (!disabled && onChange !== undefined) {
          onChange(!checked);
        }
      }}
      className={`inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full p-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action-primary ${
        checked ? "justify-end bg-action-primary" : "justify-start bg-border-strong"
      } ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
    >
      <span className="sr-only">{checked ? "On" : "Off"}</span>
      <span
        aria-hidden="true"
        className="h-[14px] w-[14px] rounded-full bg-bg-raised shadow-small"
      />
    </button>
  );
}
