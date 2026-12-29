import { CopyButton } from "./copy-button.tsx";

export interface ICopyFieldProps {
  readonly label: string;
  readonly value: string;
  readonly copyLabel?: string;
}

export function CopyField({ label, value, copyLabel }: ICopyFieldProps) {
  return (
    <div className="flex items-center justify-between gap-8 rounded-md bg-bg-subtle px-12 py-8">
      <div className="flex min-w-0 items-center gap-8">
        <span className="shrink-0 text-small text-text-tertiary">{label}</span>
        <span className="truncate font-mono text-mono-small text-text-primary">{value}</span>
      </div>
      <CopyButton value={value} label={copyLabel ?? `Copy ${label}`} />
    </div>
  );
}
