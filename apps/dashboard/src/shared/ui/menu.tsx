import type { ReactNode } from "react";

export interface IMenuProps {
  readonly children: ReactNode;
  readonly ariaLabel?: string;
  readonly className?: string;
}

export interface IMenuItemProps {
  readonly label: string;
  readonly icon?: ReactNode;
  readonly trailing?: ReactNode;
  readonly variant?: "default" | "danger";
  readonly disabled?: boolean;
  readonly onClick?: () => void;
  readonly className?: string;
}

export function Menu({ children, ariaLabel, className = "" }: IMenuProps) {
  return (
    <div
      role="menu"
      aria-label={ariaLabel}
      className={`flex flex-col rounded-lg border border-border-default bg-bg-raised p-4 shadow-overlay ${className}`.trim()}
    >
      {children}
    </div>
  );
}

export function MenuItem({
  label,
  icon,
  trailing,
  variant = "default",
  disabled = false,
  onClick,
  className = "",
}: IMenuItemProps) {
  const toneClass = variant === "danger" ? "text-status-blocked" : "text-text-primary";

  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={`flex w-full items-center gap-8 rounded-sm px-8 py-6 text-left text-body transition-colors cursor-pointer hover:bg-bg-muted disabled:opacity-40 disabled:pointer-events-none ${toneClass} ${className}`.trim()}
    >
      {icon !== undefined ? <span className="shrink-0">{icon}</span> : null}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {trailing !== undefined ? (
        <span className="shrink-0 font-mono text-mono-small text-text-tertiary">{trailing}</span>
      ) : null}
    </button>
  );
}
