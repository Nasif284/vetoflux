export interface IChipProps {
  readonly label: string;
}

export function Chip({ label }: IChipProps) {
  return (
    <span className="inline-flex items-center rounded-sm border border-border-strong px-8 py-2 font-mono text-mono-small whitespace-nowrap text-text-primary">
      {label}
    </span>
  );
}
