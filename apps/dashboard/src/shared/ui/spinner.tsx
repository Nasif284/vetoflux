import { Loader2 } from "lucide-react";

export interface SpinnerProps {
  readonly size?: "sm" | "md";
  readonly label?: string;
  readonly className?: string;
}

export function Spinner({ size = "md", label, className = "" }: SpinnerProps) {
  const iconSize = size === "sm" ? 14 : 18;

  if (label !== undefined) {
    return (
      <span role="status" className={`inline-flex items-center gap-2 ${className}`.trim()}>
        <Loader2 size={iconSize} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
        <span className="sr-only">{label}</span>
      </span>
    );
  }

  return (
    <Loader2
      size={iconSize}
      strokeWidth={1.5}
      className={`animate-spin ${className}`.trim()}
      aria-hidden="true"
    />
  );
}
