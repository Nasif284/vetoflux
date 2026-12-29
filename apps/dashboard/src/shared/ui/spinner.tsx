import { IconRefresh } from "./icons/refresh.tsx";

export interface ISpinnerProps {
  readonly size?: "sm" | "md";
  readonly label?: string;
  readonly className?: string;
}

export function Spinner({ size = "md", label, className = "" }: ISpinnerProps) {
  const iconSize = size === "sm" ? 14 : 18;

  if (label !== undefined) {
    return (
      <span role="status" className={`inline-flex items-center gap-8 ${className}`.trim()}>
        <IconRefresh size={iconSize} className="animate-spin" />
        <span className="sr-only">{label}</span>
      </span>
    );
  }

  return <IconRefresh size={iconSize} className={`animate-spin ${className}`.trim()} />;
}
