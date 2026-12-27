export interface ChipProps {
  readonly label: string;
}

export function Chip({ label }: ChipProps) {
  return (
    <span className="inline-flex items-center rounded-sm border border-border-strong px-8 py-2 font-mono text-mono-small whitespace-nowrap text-text-primary">
      {label}
    </span>
  );
}
